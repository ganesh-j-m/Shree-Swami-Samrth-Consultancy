import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler, badRequest, conflict, forbidden, notFound, validate } from "../lib/http";
import { plain } from "../lib/pagination";
import { safeFileName, uploadSingle, uploadSlotFile, validateUpload } from "../lib/files";
import { storage } from "../lib/storage";
import { audit } from "../lib/audit";
import { authenticate, enforcePasswordChange, requireStudent } from "../middleware/auth";
import { uploadLimiter, slotUploadLimiter } from "../middleware/security";
import { paymentInfo, QR_KEY, submitQrPayment } from "../services/qr-payment";
import { registrationPaymentMode } from "../services/settings";
import { notifyUsers, NotificationType } from "../services/notify";
import {
  DOC_SLOTS, documentSummary, ensureApplication, FORM_FIELDS, mergeDraft, presentForm, renderInfoPdf, renderRegistrationConfirmationPdf, slotByKey, stageLabel, submitInformation, suggestFileName, validateForm,
  type FormData,
} from "../services/application";

/**
 * Student workflow: QR payment → (after Admin verification) confirmation PDF → instructions → 39-field form → 14 document slots → final submission.
 * Every section after payment is gated on `Student.status === REGISTERED`, which only an Admin-verified payment can set.
 */
const router = Router();
router.use(authenticate, requireStudent, enforcePasswordChange);
const sid = (req: any): string => req.user!.studentId!;

async function requireRegistered(req: any, _res: any, next: any) {
  const s = await prisma.student.findUnique({ where: { id: sid(req) }, select: { status: true } });
  if (s?.status !== "REGISTERED") return next(forbidden("This section opens after the Admin verifies your registration payment."));
  next();
}

const send = (res: any, buf: Buffer, mime: string, name: string, download: boolean) => {
  res.setHeader("Content-Type", mime);
  res.setHeader("Content-Disposition", `${download ? "attachment" : "inline"}; filename="${name.replace(/"/g, "")}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(buf);
};

// ─────────── 1. Registration payment (QR + screenshot) ───────────

router.get("/payment", asyncHandler(async (req, res) => res.json(plain({ ...(await paymentInfo(sid(req))), mode: await registrationPaymentMode() }))));

router.get(
  "/payment/qr",
  asyncHandler(async (_req, res) => {
    let buf: Buffer;
    try { buf = await storage.get(QR_KEY); } catch { throw notFound("The payment QR code has not been set up yet"); }
    res.setHeader("Content-Type", buf[0] === 0xff ? "image/jpeg" : "image/png");
    res.setHeader("Cache-Control", "private, max-age=60");
    res.send(buf);
  })
);

router.post(
  "/payment/submit",
  uploadLimiter, uploadSingle,
  asyncHandler(async (req, res) => {
    if ((await registrationPaymentMode()) !== "QR") throw conflict("Registration is paid online. Use the online payment option.", "ONLINE_ONLY");
    const body = z.object({ utr: z.string().trim().min(6).max(30) }).parse(req.body);
    const { mime, ext } = validateUpload(req.file, { imageOnly: true });
    const p = await submitQrPayment(sid(req), req.user!.id, { buffer: req.file!.buffer, mime, ext, originalName: req.file!.originalname }, body.utr);
    await audit(req, { action: "payment.qr_submitted", entity: "Payment", entityId: p.id, details: { referenceId: p.referenceId } });
    res.status(201).json(plain({ id: p.id, referenceId: p.referenceId, status: p.status }));
  })
);

router.get(
  "/payment/proof",
  asyncHandler(async (req, res) => {
    const p = await prisma.payment.findFirst({ where: { studentId: sid(req), method: "QR", proofKey: { not: null } }, orderBy: { createdAt: "desc" } });
    if (!p?.proofKey) throw notFound();
    send(res, await storage.get(p.proofKey), p.proofMime ?? "image/jpeg", p.proofName ?? "payment-proof", req.query.download === "1");
  })
);

// ─────────── Overview of every section ───────────

router.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const studentId = sid(req);
    const s = await prisma.student.findUniqueOrThrow({ where: { id: studentId }, include: { profile: { include: { college: true } } } });
    const registered = s.status === "REGISTERED";
    const app = registered ? await prisma.finalApplication.findUnique({ where: { studentId } }) : null;
    const [docs, instrCount, payment] = await Promise.all([
      registered ? documentSummary(studentId) : null,
      registered ? prisma.infoDocument.count({ where: { status: "PUBLISHED" } }) : 0,
      prisma.payment.findFirst({ where: { studentId, method: "QR" }, orderBy: { createdAt: "desc" }, select: { status: true, referenceId: true, rejectionReason: true } }),
    ]);
    res.json(plain({
      registered, registrationId: s.registrationId, fullName: s.profile?.fullName, college: s.profile?.college?.name, payment,
      stage: registered ? stageLabel(app, Boolean(docs?.complete)) : null,
      instructionsCount: instrCount,
      form: app ? { status: app.status, applicationRef: app.applicationRef, version: app.currentVersion, submittedAt: app.infoSubmittedAt, remarks: app.adminRemarks } : { status: "DRAFT" },
      documents: docs, finalSubmittedAt: app?.submittedAt ?? null,
      canFinalSubmit: Boolean(registered && app && ["INFO_SUBMITTED"].includes(app.status) && docs?.complete),
    }));
  })
);

// ─────────── 2. Confirmation PDF + instructions ───────────

router.get(
  "/confirmation.pdf",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const { pdf, fileName } = await renderRegistrationConfirmationPdf(sid(req));
    send(res, pdf, "application/pdf", fileName, req.query.download === "1");
  })
);

router.get(
  "/instructions",
  requireRegistered,
  asyncHandler(async (_req, res) => {
    res.json(plain(await prisma.infoDocument.findMany({ where: { status: "PUBLISHED" }, orderBy: [{ publishedAt: "desc" }], select: { id: true, title: true, description: true, category: true, mimeType: true, sizeBytes: true, publishedAt: true, createdAt: true, version: true } })));
  })
);

router.get(
  "/instructions/:id/file",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const d = await prisma.infoDocument.findFirst({ where: { id: req.params.id, status: "PUBLISHED" } });
    if (!d) throw notFound();
    send(res, await storage.get(d.storageKey), d.mimeType, d.originalName, req.query.download === "1");
  })
);

// ─────────── 3. Final Information Form ───────────

router.get(
  "/form",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const app = await ensureApplication(sid(req));
    const s = await prisma.student.findUniqueOrThrow({ where: { id: sid(req) }, include: { profile: true } });
    const locked = !["DRAFT", "CORRECTION_REQUIRED"].includes(app.status);
    // Once submitted the full account number is never sent back to the browser (masked); while editable the owner sees their own entry.
    const data = presentForm(app.data as FormData, !locked);
    // Pre-fill identity details from the registration the student already completed (never overwrites what they typed).
    const prefill: FormData = { fullName: s.profile?.fullName, email: s.profile?.email, mobile: s.profile?.mobile };
    for (const [k, v] of Object.entries(prefill)) if (v && !data[k]) data[k] = v;
    res.json(plain({ status: app.status, locked, step: app.step, data, applicationRef: app.applicationRef, version: app.currentVersion, submittedAt: app.infoSubmittedAt, remarks: app.adminRemarks, fields: FORM_FIELDS.length }));
  })
);

router.put(
  "/form",
  requireRegistered,
  validate({ body: z.object({ data: z.record(z.any()), step: z.coerce.number().int().min(0).max(6).optional() }) }),
  asyncHandler(async (req, res) => {
    const app = await ensureApplication(sid(req));
    if (!["DRAFT", "CORRECTION_REQUIRED"].includes(app.status)) throw conflict("Submitted information is locked", "LOCKED");
    const next = mergeDraft(app.data as FormData, req.body.data);
    await prisma.finalApplication.update({ where: { id: app.id }, data: { data: next, ...(req.body.step != null ? { step: req.body.step } : {}) } });
    res.json({ ok: true, savedAt: new Date().toISOString() });
  })
);

/** Checks every field and returns per-field errors without submitting (used by the Final Review step). */
router.post(
  "/form/validate",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const app = await ensureApplication(sid(req));
    const v = validateForm(presentForm(app.data as FormData, true));
    res.json(v.ok ? { ok: true } : { ok: false, fieldErrors: v.fieldErrors });
  })
);

router.post(
  "/form/submit",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const app = await submitInformation(sid(req), req.user!.id);
    await audit(req, { action: "application.info_submitted", entity: "FinalApplication", entityId: app.id, details: { ref: app.applicationRef, version: app.currentVersion } });
    res.json(plain({ applicationRef: app.applicationRef, version: app.currentVersion, status: app.status, submittedAt: app.infoSubmittedAt }));
  })
);

router.post(
  "/form/reset",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const app = await ensureApplication(sid(req));
    if (app.status !== "DRAFT") throw conflict("Only an unsubmitted draft can be reset", "LOCKED");
    await prisma.finalApplication.update({ where: { id: app.id }, data: { data: {}, step: 0 } });
    res.json({ ok: true });
  })
);

/** Controlled edit: the student asks, an Admin decides (Admin sets the status to "Correction required"). */
router.post(
  "/form/request-correction",
  requireRegistered,
  validate({ body: z.object({ reason: z.string().trim().min(10).max(500) }) }),
  asyncHandler(async (req, res) => {
    const app = await ensureApplication(sid(req));
    if (["DRAFT", "CORRECTION_REQUIRED"].includes(app.status)) throw badRequest("You can already edit your information");
    const t = await prisma.supportTicket.create({ data: { studentId: sid(req), subject: `Correction request – ${app.applicationRef}`, messages: { create: { authorId: req.user!.id, authorRole: "STUDENT", message: req.body.reason } } } });
    await audit(req, { action: "application.correction_requested", entity: "FinalApplication", entityId: app.id, details: { ticketId: t.id } });
    res.status(201).json({ ok: true, ticketId: t.id });
  })
);

router.get(
  "/form/versions",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const app = await ensureApplication(sid(req));
    res.json(plain(await prisma.finalApplicationVersion.findMany({ where: { applicationId: app.id }, orderBy: { version: "desc" }, select: { version: true, note: true, createdAt: true } })));
  })
);

router.get(
  "/form.pdf",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const { pdf, fileName } = await renderInfoPdf(sid(req));
    send(res, pdf, "application/pdf", fileName, req.query.download !== "0");
  })
);

// ─────────── 4. Required documents (14 slots, 300 KB each) ───────────

const statusOf = (d: any | undefined, submitted: boolean) =>
  !d ? "NOT_UPLOADED" : d.verificationStatus === "VERIFIED" ? "APPROVED" : d.verificationStatus === "REJECTED" ? (d.reuploadRequested ? "REUPLOAD_REQUIRED" : "REJECTED") : submitted ? "UNDER_VERIFICATION" : "UPLOADED";

router.get(
  "/documents",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const studentId = sid(req);
    const [docs, app, s] = await Promise.all([
      prisma.uploadedDocument.findMany({ where: { studentId, slot: { not: null }, deletedAt: null } }),
      prisma.finalApplication.findUnique({ where: { studentId } }),
      prisma.student.findUniqueOrThrow({ where: { id: studentId }, include: { profile: { select: { fullName: true } } } }),
    ]);
    const by = new Map(docs.map((d) => [d.slot!, d]));
    const submitted = Boolean(app?.submittedAt);
    res.json(plain({
      maxKb: 300,
      slots: DOC_SLOTS.map((sl) => {
        const d = by.get(sl.key);
        const ext = sl.imageOnly ? "jpg" : "pdf";
        return { key: sl.key, label: sl.label, required: sl.required, formats: sl.imageOnly ? "JPG, PNG" : "PDF, JPG, PNG", suggestedName: suggestFileName(s.profile?.fullName ?? "", sl, ext), hint: sl.hint ?? null,
          status: statusOf(d, submitted), document: d ? { id: d.id, name: d.originalName, sizeKb: Math.round((d.sizeBytes / 1024) * 10) / 10, mimeType: d.mimeType, remarks: d.remarks, uploadedAt: d.createdAt, version: d.version } : null };
      }),
      summary: await documentSummary(studentId),
      locked: submitted && !["CORRECTION_REQUIRED"].includes(app!.status),
    }));
  })
);

router.post(
  "/documents/:slot",
  requireRegistered, slotUploadLimiter, uploadSlotFile,
  asyncHandler(async (req, res) => {
    const slot = slotByKey(req.params.slot);
    if (!slot) throw notFound("Unknown document");
    const studentId = sid(req);
    const app = await prisma.finalApplication.findUnique({ where: { studentId } });
    if (app?.submittedAt && app.status !== "CORRECTION_REQUIRED") {
      const cur = await prisma.uploadedDocument.findFirst({ where: { studentId, slot: slot.key, deletedAt: null } });
      if (!cur || cur.verificationStatus !== "REJECTED") throw conflict("Your application is submitted. Documents can only be replaced when the Admin asks for a re-upload.", "LOCKED");
    }
    const { mime, ext, size } = validateUpload(req.file, { imageOnly: slot.imageOnly });
    const name = safeFileName((typeof req.body?.fileName === "string" && req.body.fileName.trim()) || req.file!.originalname);
    const key = `students/${studentId}/${slot.key}/${randomUUID()}.${ext}`;
    await storage.put(key, req.file!.buffer, mime);
    const doc = await prisma.$transaction(async (tx) => {
      const prev = await tx.uploadedDocument.findFirst({ where: { studentId, slot: slot.key, deletedAt: null }, orderBy: { version: "desc" } });
      if (prev) await tx.uploadedDocument.update({ where: { id: prev.id }, data: { deletedAt: new Date() } }); // old version kept for history
      const d = await tx.uploadedDocument.create({ data: { studentId, type: slot.type, slot: slot.key, originalName: name, storageKey: key, mimeType: mime, sizeBytes: size, version: (prev?.version ?? 0) + 1, uploadedById: req.user!.id } });
      await tx.documentAccessLog.create({ data: { documentId: d.id, userId: req.user!.id, action: prev ? "REPLACE" : "UPLOAD", ipAddress: req.ip } });
      return d;
    });
    res.status(201).json(plain({ id: doc.id, slot: slot.key, name: doc.originalName, sizeKb: Math.round((size / 1024) * 10) / 10, version: doc.version }));
  })
);

router.delete(
  "/documents/:slot",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const studentId = sid(req);
    const slot = slotByKey(req.params.slot);
    if (!slot) throw notFound();
    const app = await prisma.finalApplication.findUnique({ where: { studentId } });
    if (app?.submittedAt && app.status !== "CORRECTION_REQUIRED") throw conflict("Your application is submitted and locked", "LOCKED");
    const d = await prisma.uploadedDocument.findFirst({ where: { studentId, slot: slot.key, deletedAt: null } });
    if (!d) throw notFound();
    if (d.verificationStatus === "VERIFIED") throw badRequest("An approved document cannot be removed");
    await prisma.uploadedDocument.update({ where: { id: d.id }, data: { deletedAt: new Date() } }); // history is kept; the file is never deleted
    res.json({ ok: true });
  })
);

router.get(
  "/documents/:id/file",
  requireRegistered,
  validate({ params: z.object({ id: z.string().min(10).max(60) }) }),
  asyncHandler(async (req, res) => {
    const d = await prisma.uploadedDocument.findFirst({ where: { id: req.params.id, studentId: sid(req), slot: { not: null } } });
    if (!d) throw notFound();
    await prisma.documentAccessLog.create({ data: { documentId: d.id, userId: req.user!.id, action: req.query.download === "1" ? "DOWNLOAD" : "VIEW", ipAddress: req.ip } });
    send(res, await storage.get(d.storageKey), d.mimeType, d.originalName, req.query.download === "1");
  })
);

// ─────────── 5. Final submission ───────────

router.post(
  "/submit",
  requireRegistered,
  asyncHandler(async (req, res) => {
    const studentId = sid(req);
    const app = await ensureApplication(studentId);
    if (app.status !== "INFO_SUBMITTED") throw badRequest(app.submittedAt ? "Your application is already submitted" : "Submit the Final Information Form first");
    const docs = await documentSummary(studentId);
    if (docs.missing.length) throw badRequest("Upload all mandatory documents before final submission", { missing: docs.missing });
    if (docs.rejected.length) throw badRequest("Re-upload the rejected documents first", { rejected: docs.rejected });
    const updated = await prisma.finalApplication.update({ where: { id: app.id }, data: { status: "SUBMITTED", submittedAt: new Date() } });
    await audit(req, { action: "application.final_submitted", entity: "FinalApplication", entityId: app.id, details: { ref: app.applicationRef } });
    const s = await prisma.student.findUniqueOrThrow({ where: { id: studentId }, select: { profile: { select: { fullName: true, collegeId: true } } } });
    const staff = await prisma.user.findMany({ where: { isActive: true, deletedAt: null, role: { name: { in: ["SUPER_ADMIN", "ADMIN"] } } }, select: { id: true, collegeScope: true } });
    const cid = s.profile?.collegeId;
    await notifyUsers(staff.filter((u) => !u.collegeScope.length || (cid && u.collegeScope.includes(cid))).map((u) => u.id), { type: NotificationType.APPLICATION_UPDATE, title: "New application submitted", message: `${s.profile?.fullName ?? "A student"} submitted application ${app.applicationRef}.`, data: { studentId } }, { skipExternal: true });
    res.json(plain({ applicationRef: updated.applicationRef, submittedAt: updated.submittedAt, status: updated.status }));
  })
);

export default router;
