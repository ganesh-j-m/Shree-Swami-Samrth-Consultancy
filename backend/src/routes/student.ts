import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler, badRequest, conflict, forbidden, idParam, notFound, validate, vq } from "../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../lib/pagination";
import { safeFileName, uploadSingle, validateUpload } from "../lib/files";
import { storage } from "../lib/storage";
import { audit } from "../lib/audit";
import { authenticate, enforcePasswordChange, requireStudent } from "../middleware/auth";
import { uploadLimiter } from "../middleware/security";
import { createPaymentOrder, mockCheckout, reportCheckoutFailure, verifyCheckout } from "../services/payments";
import { renderCertificatePdf, renderReceiptPdf } from "../services/documents-pdf";
import { applyToScholarship, reportAwardReceived } from "../services/scholarship-flow";
import { missingProfileFields, profileSchema, REQUIRED_DOCUMENTS, REQUIRED_PROFILE_FIELDS, serializeProfile, upsertProfile } from "../services/students";
import { getSetting, registrationPaymentMode } from "../services/settings";
import { env } from "../config/env";

const router = Router();
router.use(authenticate, requireStudent, enforcePasswordChange);

const sid = (req: any): string => req.user!.studentId!;

const SINGLE_DOCS = ["PHOTO", "AADHAAR", "COLLEGE_ID", "BONAFIDE", "MARKSHEET", "INCOME_CERTIFICATE"] as const;
const docTypes = z.enum(["PHOTO", "AADHAAR", "COLLEGE_ID", "BONAFIDE", "MARKSHEET", "INCOME_CERTIFICATE", "OTHER"]);

// ─────────── Dashboard ───────────

router.get(
  "/dashboard",
  asyncHandler(async (req, res) => {
    const studentId = sid(req);
    const student = await prisma.student.findUniqueOrThrow({
      where: { id: studentId },
      include: { profile: { include: { college: true, course: true } }, documents: { where: { deletedAt: null } }, academicYear: true },
    });
    const [latestPayment, certificate, appGroups, unread, deadlines, fee] = await Promise.all([
      prisma.payment.findFirst({ where: { studentId }, orderBy: { createdAt: "desc" } }),
      prisma.certificate.findUnique({ where: { studentId_type: { studentId, type: "REGISTRATION" } } }),
      prisma.scholarshipApplication.groupBy({ by: ["status"], where: { studentId }, _count: { _all: true } }),
      prisma.notification.count({ where: { userId: req.user!.id, channel: "IN_APP", readAt: null } }),
      prisma.scholarship.findMany({
        where: { deletedAt: null, status: "ACTIVE", deadline: { gte: new Date(), lte: new Date(Date.now() + 21 * 864e5) }, applications: { none: { studentId } } },
        orderBy: { deadline: "asc" },
        take: 5,
        select: { id: true, name: true, deadline: true, amount: true },
      }),
      getSetting("registrationFee"),
    ]);
    const missing = missingProfileFields(student.profile as any);
    const have = new Set(student.documents.map((d) => d.type as string));
    const missingDocuments = REQUIRED_DOCUMENTS.filter((d) => !have.has(d));
    const total = REQUIRED_PROFILE_FIELDS.length + REQUIRED_DOCUMENTS.length;
    const done = total - missing.length - missingDocuments.length;
    res.json(plain({
      student: { id: student.id, status: student.status, registrationId: student.registrationId, registeredAt: student.registeredAt, academicYear: student.academicYear?.label, fullName: student.profile?.fullName, college: student.profile?.college?.name, course: student.profile?.course?.name },
      completion: { percent: Math.round((done / total) * 100), missingFields: missing, missingDocuments },
      payment: latestPayment ? { id: latestPayment.id, status: latestPayment.status, amount: latestPayment.amount, receiptNo: latestPayment.receiptNo, paidAt: latestPayment.paidAt } : null,
      fee,
      certificate: certificate ? { certificateNo: certificate.certificateNo, issuedAt: certificate.issuedAt, revoked: Boolean(certificate.revokedAt) } : null,
      applications: Object.fromEntries(appGroups.map((g) => [g.status, g._count._all])),
      unreadNotifications: unread,
      upcomingDeadlines: deadlines,
      paymentMode: env.PAYMENT_MODE,
      registrationMode: await registrationPaymentMode(),
    }));
  })
);

// ─────────── Profile ───────────

router.get(
  "/profile",
  asyncHandler(async (req, res) => {
    const s = await prisma.student.findUniqueOrThrow({ where: { id: sid(req) }, include: { profile: true, user: { select: { loginId: true } } } });
    res.json(plain({ loginId: s.user.loginId, status: s.status, registrationId: s.registrationId, storyConsent: s.storyConsent, photoConsent: s.photoConsent, profile: serializeProfile(s.profile) }));
  })
);

router.put(
  "/profile",
  validate({ body: profileSchema }),
  asyncHandler(async (req, res) => {
    const studentId = sid(req);
    const s = await prisma.student.findUniqueOrThrow({ where: { id: studentId }, include: { profile: true } });
    const body = req.body as z.infer<typeof profileSchema>;
    if (s.status === "REGISTERED" && s.profile) {
      // Identity fields printed on the certificate are locked after registration — changes go through support.
      const changed = body.fullName !== s.profile.fullName || (body.collegeId && body.collegeId !== s.profile.collegeId) || (body.prn && body.prn !== s.profile.prn);
      if (changed) throw badRequest("Your name, college and PRN are locked after registration. Please raise a support ticket to change them.");
    }
    if (body.mobile !== s.profile?.mobile) {
      const used = await prisma.user.findFirst({ where: { mobile: body.mobile, id: { not: req.user!.id } } });
      if (used) throw conflict("This mobile number is used by another account", "DUPLICATE_MOBILE");
    }
    if (body.email && body.email !== s.profile?.email) {
      const used = await prisma.user.findFirst({ where: { email: body.email, id: { not: req.user!.id } } });
      if (used) throw conflict("This email is used by another account", "DUPLICATE_EMAIL");
    }
    const profile = await upsertProfile(studentId, body);
    await prisma.user.update({ where: { id: req.user!.id }, data: { fullName: body.fullName, mobile: body.mobile, ...(body.email ? { email: body.email } : {}) } });
    res.json(plain({ profile: serializeProfile(profile) }));
  })
);

router.post(
  "/profile/submit",
  asyncHandler(async (req, res) => {
    const studentId = sid(req);
    const s = await prisma.student.findUniqueOrThrow({ where: { id: studentId }, include: { profile: true, documents: { where: { deletedAt: null } } } });
    const missing = missingProfileFields(s.profile as any);
    const have = new Set(s.documents.map((d) => d.type as string));
    // QR mode: the full 14-slot document upload happens after the Admin confirms the payment, so only the profile gates payment.
    const missingDocuments = (await registrationPaymentMode()) === "QR" ? [] : REQUIRED_DOCUMENTS.filter((d) => !have.has(d));
    if (missing.length || missingDocuments.length) throw badRequest("Please complete all required details and documents", { missing, missingDocuments });
    if (s.status === "DRAFT") await prisma.student.update({ where: { id: studentId }, data: { status: "SUBMITTED" } });
    res.json({ ok: true, status: s.status === "DRAFT" ? "SUBMITTED" : s.status });
  })
);

router.patch(
  "/consent",
  validate({ body: z.object({ storyConsent: z.boolean(), photoConsent: z.boolean() }) }),
  asyncHandler(async (req, res) => {
    const photoConsent = req.body.storyConsent && req.body.photoConsent;
    await prisma.student.update({ where: { id: sid(req) }, data: { storyConsent: req.body.storyConsent, photoConsent } });
    res.json({ ok: true, storyConsent: req.body.storyConsent, photoConsent });
  })
);

// ─────────── Documents ───────────

router.get(
  "/documents",
  asyncHandler(async (req, res) => {
    res.json(await prisma.uploadedDocument.findMany({ where: { studentId: sid(req), slot: null, deletedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, type: true, originalName: true, mimeType: true, sizeBytes: true, verificationStatus: true, remarks: true, createdAt: true } }));
  })
);

router.post(
  "/documents",
  uploadLimiter,
  uploadSingle,
  asyncHandler(async (req, res) => {
    const type = docTypes.parse(req.body?.type);
    const { mime, ext, size } = validateUpload(req.file, { imageOnly: type === "PHOTO" });
    const studentId = sid(req);
    if (type === "OTHER") {
      const n = await prisma.uploadedDocument.count({ where: { studentId, type, slot: null, deletedAt: null } });
      if (n >= 5) throw badRequest("You can upload at most 5 additional documents");
    }
    const key = `students/${studentId}/${randomUUID()}.${ext}`;
    await storage.put(key, req.file!.buffer, mime);
    const doc = await prisma.$transaction(async (tx) => {
      if ((SINGLE_DOCS as readonly string[]).includes(type)) {
        await tx.uploadedDocument.updateMany({ where: { studentId, type, slot: null, deletedAt: null }, data: { deletedAt: new Date() } }); // replaced by the new upload
      }
      return tx.uploadedDocument.create({
        data: { studentId, type, originalName: safeFileName(req.file!.originalname), storageKey: key, mimeType: mime, sizeBytes: size, uploadedById: req.user!.id },
        select: { id: true, type: true, originalName: true, verificationStatus: true, createdAt: true },
      });
    });
    res.status(201).json(doc);
  })
);

router.delete(
  "/documents/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const doc = await prisma.uploadedDocument.findFirst({ where: { id: req.params.id, studentId: sid(req), deletedAt: null } });
    if (!doc) throw notFound();
    if (doc.verificationStatus === "VERIFIED") throw badRequest("Verified documents cannot be removed. Upload a new one to replace it.");
    await prisma.uploadedDocument.update({ where: { id: doc.id }, data: { deletedAt: new Date() } });
    res.json({ ok: true });
  })
);

// ─────────── Payments ───────────

router.get(
  "/payments",
  asyncHandler(async (req, res) => {
    res.json(plain(await prisma.payment.findMany({ where: { studentId: sid(req) }, orderBy: { createdAt: "desc" }, select: { id: true, receiptNo: true, amount: true, currency: true, status: true, method: true, paidAt: true, createdAt: true, failureReason: true, refundedAt: true } })));
  })
);

router.post("/payment/order", asyncHandler(async (req, res) => res.status(201).json(await createPaymentOrder(sid(req)))));

router.post(
  "/payment/verify",
  validate({ body: z.object({ orderId: z.string().min(5).max(80), paymentId: z.string().min(5).max(80), signature: z.string().min(10).max(200) }) }),
  asyncHandler(async (req, res) => res.json(await verifyCheckout(sid(req), req.body)))
);

router.post(
  "/payment/failure",
  validate({ body: z.object({ orderId: z.string().min(5).max(80), reason: z.string().max(200).optional() }) }),
  asyncHandler(async (req, res) => {
    await reportCheckoutFailure(sid(req), req.body.orderId, req.body.reason);
    res.json({ ok: true });
  })
);

/** Development stand-in for the Razorpay popup. Returns 404 unless PAYMENT_MODE=mock. */
router.post(
  "/payment/mock",
  validate({ body: z.object({ orderId: z.string().min(5).max(80), outcome: z.enum(["success", "failure"]) }) }),
  asyncHandler(async (req, res) => res.json(await mockCheckout(sid(req), req.body.orderId, req.body.outcome)))
);

router.get(
  "/payments/:id/receipt",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const p = await prisma.payment.findFirst({ where: { id: req.params.id, studentId: sid(req), status: { in: ["SUCCESS", "REFUNDED"] } } });
    if (!p) throw notFound("Receipt not available");
    const { pdf, fileName } = await renderReceiptPdf(p.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(pdf);
  })
);

// ─────────── Certificate ───────────

router.get(
  "/certificate",
  asyncHandler(async (req, res) => {
    const c = await prisma.certificate.findUnique({ where: { studentId_type: { studentId: sid(req), type: "REGISTRATION" } } });
    if (!c) return res.json({ certificate: null });
    res.json(plain({ certificate: { certificateNo: c.certificateNo, issuedAt: c.issuedAt, revoked: Boolean(c.revokedAt), revokedReason: c.revokedReason } }));
  })
);

router.get(
  "/certificate/pdf",
  asyncHandler(async (req, res) => {
    const c = await prisma.certificate.findUnique({ where: { studentId_type: { studentId: sid(req), type: "REGISTRATION" } } });
    if (!c || c.revokedAt) throw notFound("No valid certificate available");
    const { pdf, fileName } = await renderCertificatePdf(c.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(pdf);
  })
);

// ─────────── Scholarships & applications ───────────

router.get(
  "/scholarships",
  validate({ query: pageQuery.extend({ q: z.string().trim().max(100).optional(), category: z.string().optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where: any = {
      deletedAt: null,
      status: { in: ["ACTIVE", "UPCOMING"] },
      ...(q.category ? { category: q.category } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { provider: { contains: q.q, mode: "insensitive" } }] } : {}),
    };
    const [items, total, mine] = await Promise.all([
      prisma.scholarship.findMany({ where, orderBy: [{ deadline: "asc" }, { name: "asc" }], ...pageArgs(q) }),
      prisma.scholarship.count({ where }),
      prisma.scholarshipApplication.findMany({ where: { studentId: sid(req) }, select: { scholarshipId: true, status: true } }),
    ]);
    const m = new Map(mine.map((a) => [a.scholarshipId, a.status]));
    res.json(plain(paged(items.map((s) => ({ ...s, applicationStatus: m.get(s.id) ?? null })), total, q)));
  })
);

router.post(
  "/scholarships/:id/apply",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const app = await applyToScholarship(sid(req), req.params.id);
    await audit(req, { action: "application.apply", entity: "ScholarshipApplication", entityId: app.id });
    res.status(201).json(plain(app));
  })
);

router.get(
  "/applications",
  asyncHandler(async (req, res) => {
    const apps = await prisma.scholarshipApplication.findMany({
      where: { studentId: sid(req) },
      orderBy: { updatedAt: "desc" },
      include: {
        scholarship: { select: { id: true, name: true, provider: true, amount: true, deadline: true } },
        history: { orderBy: { createdAt: "asc" }, select: { toStatus: true, remarks: true, createdAt: true } },
        award: { select: { amount: true, awardDate: true, verificationStatus: true, remarks: true } },
        verifications: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, studentNote: true, adminNote: true, approverNote: true, createdAt: true } },
      },
    });
    res.json(plain(apps));
  })
);

router.post(
  "/applications/:id/report-award",
  uploadLimiter,
  uploadSingle,
  asyncHandler(async (req, res) => {
    const body = z.object({ amount: z.coerce.number().positive().max(1e8), note: z.string().trim().max(500).optional() }).parse(req.body);
    const studentId = sid(req);
    const app = await prisma.scholarshipApplication.findFirst({ where: { id: req.params.id, studentId } });
    if (!app) throw notFound("Application not found");
    let evidenceDocId: string | undefined;
    if (req.file) {
      const { mime, ext, size } = validateUpload(req.file);
      const key = `students/${studentId}/${randomUUID()}.${ext}`;
      await storage.put(key, req.file.buffer, mime);
      const doc = await prisma.uploadedDocument.create({ data: { studentId, type: "AWARD_EVIDENCE", originalName: safeFileName(req.file.originalname), storageKey: key, mimeType: mime, sizeBytes: size, uploadedById: req.user!.id } });
      evidenceDocId = doc.id;
    }
    const v = await reportAwardReceived(studentId, app.id, { amount: body.amount, note: body.note, evidenceDocId });
    await audit(req, { action: "award.reported", entity: "ScholarshipVerification", entityId: v.id });
    res.status(201).json(plain(v));
  })
);

// ─────────── Support tickets ───────────

router.get(
  "/tickets",
  asyncHandler(async (req, res) => {
    res.json(plain(await prisma.supportTicket.findMany({ where: { studentId: sid(req) }, orderBy: { updatedAt: "desc" }, include: { _count: { select: { messages: true } } } })));
  })
);

router.post(
  "/tickets",
  validate({ body: z.object({ subject: z.string().trim().min(4).max(150), message: z.string().trim().min(5).max(2000) }) }),
  asyncHandler(async (req, res) => {
    const t = await prisma.supportTicket.create({
      data: { studentId: sid(req), subject: req.body.subject, messages: { create: { authorId: req.user!.id, authorRole: "STUDENT", message: req.body.message } } },
    });
    res.status(201).json(plain(t));
  })
);

router.get(
  "/tickets/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const t = await prisma.supportTicket.findFirst({ where: { id: req.params.id, studentId: sid(req) }, include: { messages: { orderBy: { createdAt: "asc" } } } });
    if (!t) throw notFound();
    res.json(plain(t));
  })
);

router.post(
  "/tickets/:id/messages",
  validate({ params: idParam, body: z.object({ message: z.string().trim().min(1).max(2000) }) }),
  asyncHandler(async (req, res) => {
    const t = await prisma.supportTicket.findFirst({ where: { id: req.params.id, studentId: sid(req) } });
    if (!t) throw notFound();
    if (t.status === "CLOSED") throw forbidden("This ticket is closed. Please open a new one.");
    const m = await prisma.supportTicket.update({
      where: { id: t.id },
      data: { status: t.status === "RESOLVED" ? "OPEN" : t.status, messages: { create: { authorId: req.user!.id, authorRole: "STUDENT", message: req.body.message } } },
    });
    res.status(201).json(plain(m));
  })
);

export default router;
