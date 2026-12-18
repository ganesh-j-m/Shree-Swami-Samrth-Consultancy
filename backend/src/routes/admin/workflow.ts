import { Router } from "express";
import archiver from "archiver";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma, Prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, conflict, idParam, notFound, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { safeFileName, uploadSingle, validateUpload } from "../../lib/files";
import { storage } from "../../lib/storage";
import { audit } from "../../lib/audit";
import { assertStudentAccess, requirePermission, studentScope } from "../../middleware/auth";
import { QR_KEY, approveQrPayment, rejectQrPayment } from "../../services/qr-payment";
import { getSetting, setSetting } from "../../services/settings";
import { DOC_SLOTS, documentSummary, presentForm, renderInfoPdf, stageLabel, type FormData } from "../../services/application";
import { notifyStudent, notifyUsers, NotificationType } from "../../services/notify";

const router = Router();
const send = (res: any, buf: Buffer, mime: string, name: string, download: boolean) => {
  res.setHeader("Content-Type", mime);
  res.setHeader("Content-Disposition", `${download ? "attachment" : "inline"}; filename="${name.replace(/"/g, "")}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(buf);
};

// ═════════════ A. Registration payment: QR settings + verification queue ═════════════
const verify = requirePermission("payments.verify");

router.get("/payment-qr/config", verify, asyncHandler(async (_req, res) => {
  let hasQr = true;
  try { await storage.get(QR_KEY); } catch { hasQr = false; }
  res.json({ ...(await getSetting("paymentQr")), fee: await getSetting("registrationFee"), hasQr });
}));

router.put(
  "/payment-qr/config", verify,
  validate({ body: z.object({ mode: z.enum(["QR", "ONLINE"]), payeeName: z.string().max(120), upiId: z.string().max(80), instructions: z.string().max(1200), amount: z.coerce.number().min(1).max(1_000_000) }) }),
  asyncHandler(async (req, res) => {
    const { amount, ...qr } = req.body;
    await setSetting("paymentQr", qr, req.user!.id);
    const fee = await getSetting("registrationFee");
    if (Number(fee.amount) !== Number(amount)) await setSetting("registrationFee", { ...fee, amount }, req.user!.id);
    await audit(req, { action: "payment_qr.config", entity: "SystemSettings", entityId: "paymentQr", details: { mode: qr.mode, amount } });
    res.json({ ok: true });
  })
);

router.post("/payment-qr/image", verify, uploadSingle, asyncHandler(async (req, res) => {
  const { mime } = validateUpload(req.file, { imageOnly: true });
  await storage.put(QR_KEY, req.file!.buffer, mime);
  await audit(req, { action: "payment_qr.image", entity: "SystemSettings", entityId: "paymentQr" });
  res.json({ ok: true });
}));

router.get("/payment-qr/image", requirePermission("payments.view", "payments.verify"), asyncHandler(async (_req, res) => {
  let buf: Buffer;
  try { buf = await storage.get(QR_KEY); } catch { throw notFound("No QR uploaded"); }
  res.setHeader("Content-Type", buf[0] === 0xff ? "image/jpeg" : "image/png");
  res.setHeader("Cache-Control", "private, no-store");
  res.send(buf);
}));

const queueQuery = pageQuery.extend({ status: z.enum(["PENDING_VERIFICATION", "SUCCESS", "REJECTED", "ALL"]).default("PENDING_VERIFICATION"), q: z.string().trim().max(100).optional() });
router.get(
  "/payment-qr/queue", requirePermission("payments.view", "payments.verify"), validate({ query: queueQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<z.infer<typeof queueQuery>>(req);
    const and: Prisma.PaymentWhereInput[] = [{ method: "QR", student: { deletedAt: null, ...studentScope(req.user!) } }];
    if (q.status !== "ALL") and.push({ status: q.status });
    if (q.q) { const c = { contains: q.q, mode: "insensitive" as const }; and.push({ OR: [{ referenceId: c }, { utr: c }, { receiptNo: c }, { student: { registrationId: c } }, { student: { profile: { is: { OR: [{ fullName: c }, { mobile: c }] } } } }] }); }
    const where = { AND: and };
    const [items, total, counts] = await Promise.all([
      prisma.payment.findMany({ where, orderBy: { submittedAt: "desc" }, ...pageArgs(q), select: { id: true, referenceId: true, utr: true, amount: true, status: true, submittedAt: true, reviewedAt: true, rejectionReason: true, receiptNo: true, studentId: true, student: { select: { registrationId: true, profile: { select: { fullName: true, mobile: true, college: { select: { name: true } } } } } } } }),
      prisma.payment.count({ where }),
      prisma.payment.groupBy({ by: ["status"], where: { method: "QR", student: { deletedAt: null, ...studentScope(req.user!) } }, _count: { _all: true } }),
    ]);
    res.json(plain({ ...paged(items, total, q), counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) }));
  })
);

router.get("/payment-qr/:id", requirePermission("payments.view", "payments.verify"), validate({ params: idParam }), asyncHandler(async (req, res) => {
  const p = await prisma.payment.findFirst({ where: { id: req.params.id, method: "QR" }, include: { reviews: { orderBy: { createdAt: "asc" } }, student: { include: { profile: { include: { college: true, course: true } } } } } });
  if (!p) throw notFound();
  await assertStudentAccess(req.user!, p.studentId);
  const users = await prisma.user.findMany({ where: { id: { in: p.reviews.map((r) => r.byUserId).filter((x): x is string => !!x) } }, select: { id: true, fullName: true, loginId: true } });
  const nm = new Map(users.map((u) => [u.id, u.fullName ?? u.loginId]));
  res.json(plain({ ...p, proofKey: undefined, reviews: p.reviews.map((r) => ({ ...r, by: r.byUserId ? nm.get(r.byUserId) : null })) }));
}));

router.get("/payment-qr/:id/proof", requirePermission("payments.view", "payments.verify"), validate({ params: idParam }), asyncHandler(async (req, res) => {
  const p = await prisma.payment.findFirst({ where: { id: req.params.id, method: "QR", proofKey: { not: null } } });
  if (!p?.proofKey) throw notFound();
  await assertStudentAccess(req.user!, p.studentId);
  send(res, await storage.get(p.proofKey), p.proofMime ?? "image/jpeg", p.proofName ?? `${p.referenceId}.jpg`, req.query.download === "1");
}));

router.post("/payment-qr/:id/approve", verify, validate({ params: idParam, body: z.object({ remarks: z.string().trim().max(300).optional() }) }), asyncHandler(async (req, res) => {
  const p = await prisma.payment.findUnique({ where: { id: req.params.id } });
  if (!p) throw notFound();
  await assertStudentAccess(req.user!, p.studentId);
  const out: any = await approveQrPayment(p.id, req.user!.id, req.body.remarks);
  if (out.duplicate) throw conflict("This student already has a confirmed registration payment", "DUPLICATE_PAYMENT");
  await audit(req, { action: "payment_qr.approve", entity: "Payment", entityId: p.id, details: { referenceId: p.referenceId, amount: Number(p.amount) } });
  res.json({ ok: true, status: "SUCCESS" });
}));

router.post("/payment-qr/:id/reject", verify, validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5).max(300) }) }), asyncHandler(async (req, res) => {
  const p = await prisma.payment.findUnique({ where: { id: req.params.id } });
  if (!p) throw notFound();
  await assertStudentAccess(req.user!, p.studentId);
  await rejectQrPayment(p.id, req.user!.id, req.body.reason);
  await audit(req, { action: "payment_qr.reject", entity: "Payment", entityId: p.id, details: { reason: req.body.reason } });
  res.json({ ok: true, status: "REJECTED" });
}));

// ═════════════ B. Important Documents & Instructions ═════════════
const manage = requirePermission("documents.manage");
const infoBody = z.object({ title: z.string().trim().min(3).max(150), description: z.string().trim().max(500).default(""), category: z.string().trim().min(2).max(40).default("INSTRUCTIONS"), publish: z.enum(["true", "false"]).optional() });

router.get("/info-docs", manage, asyncHandler(async (_req, res) => {
  res.json(plain(await prisma.infoDocument.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }], select: { id: true, title: true, description: true, category: true, status: true, mimeType: true, sizeBytes: true, version: true, publishedAt: true, createdAt: true, updatedAt: true } })));
}));

async function announcePublished(title: string) {
  const students = await prisma.student.findMany({ where: { status: "REGISTERED", deletedAt: null, user: { isActive: true } }, select: { userId: true } });
  await notifyUsers(students.map((s) => s.userId), { type: NotificationType.ANNOUNCEMENT, title: "New document published", message: `"${title}" is now available under Important Documents & Instructions.` }, { skipExternal: true });
}

router.post("/info-docs", manage, uploadSingle, asyncHandler(async (req, res) => {
  const b = infoBody.parse(req.body);
  const { mime, ext, size } = validateUpload(req.file);
  const key = `info/${randomUUID()}.${ext}`;
  await storage.put(key, req.file!.buffer, mime);
  const pub = b.publish === "true";
  const d = await prisma.infoDocument.create({ data: { title: b.title, description: b.description, category: b.category, status: pub ? "PUBLISHED" : "DRAFT", publishedAt: pub ? new Date() : null, storageKey: key, originalName: safeFileName(req.file!.originalname), mimeType: mime, sizeBytes: size, uploadedById: req.user!.id } });
  await audit(req, { action: "info_doc.create", entity: "InfoDocument", entityId: d.id, details: { title: d.title, published: pub } });
  if (pub) await announcePublished(d.title);
  res.status(201).json(plain({ id: d.id, status: d.status }));
}));

router.put("/info-docs/:id", manage, validate({ params: idParam, body: z.object({ title: z.string().trim().min(3).max(150), description: z.string().trim().max(500), category: z.string().trim().min(2).max(40), status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]) }) }), asyncHandler(async (req, res) => {
  const cur = await prisma.infoDocument.findUnique({ where: { id: req.params.id } });
  if (!cur) throw notFound();
  const publishing = req.body.status === "PUBLISHED" && cur.status !== "PUBLISHED";
  const d = await prisma.infoDocument.update({ where: { id: cur.id }, data: { ...req.body, publishedAt: publishing ? new Date() : cur.publishedAt } });
  await audit(req, { action: "info_doc.update", entity: "InfoDocument", entityId: d.id, details: { status: d.status } });
  if (publishing) await announcePublished(d.title);
  res.json({ ok: true });
}));

router.post("/info-docs/:id/replace", manage, uploadSingle, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const cur = await prisma.infoDocument.findUnique({ where: { id: req.params.id } });
  if (!cur) throw notFound();
  const { mime, ext, size } = validateUpload(req.file);
  const key = `info/${randomUUID()}.${ext}`;
  await storage.put(key, req.file!.buffer, mime); // the previous file stays in storage
  await prisma.infoDocument.update({ where: { id: cur.id }, data: { storageKey: key, originalName: safeFileName(req.file!.originalname), mimeType: mime, sizeBytes: size, version: cur.version + 1 } });
  await audit(req, { action: "info_doc.replace", entity: "InfoDocument", entityId: cur.id, details: { version: cur.version + 1 } });
  res.json({ ok: true, version: cur.version + 1 });
}));

router.get("/info-docs/:id/file", manage, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const d = await prisma.infoDocument.findUnique({ where: { id: req.params.id } });
  if (!d) throw notFound();
  send(res, await storage.get(d.storageKey), d.mimeType, d.originalName, req.query.download === "1");
}));

// ═════════════ C. ALL STUDENT DOCUMENTS: College → Student → record ═════════════
const docsView = requirePermission("documents.manage", "documents.verify", "students.view");

router.get("/docs/colleges", docsView, asyncHandler(async (req, res) => {
  const scope = req.user!.role === "SUPER_ADMIN" || !req.user!.collegeScope.length ? Prisma.empty : Prisma.sql`AND c.id IN (${Prisma.join(req.user!.collegeScope)})`;
  const rows = await prisma.$queryRaw<any[]>`
    SELECT c.id, c.name, c.university,
      count(DISTINCT s.id)::int AS students,
      count(DISTINCT s.id) FILTER (WHERE s.status = 'REGISTERED')::int AS registered,
      count(DISTINCT fa."studentId") FILTER (WHERE fa."submittedAt" IS NOT NULL)::int AS submitted,
      count(DISTINCT d."id") FILTER (WHERE d."verificationStatus" = 'PENDING')::int AS "pendingDocs"
    FROM "College" c
    LEFT JOIN "StudentProfile" sp ON sp."collegeId" = c.id
    LEFT JOIN "Student" s ON s.id = sp."studentId" AND s."deletedAt" IS NULL
    LEFT JOIN "FinalApplication" fa ON fa."studentId" = s.id
    LEFT JOIN "UploadedDocument" d ON d."studentId" = s.id AND d."slot" IS NOT NULL AND d."deletedAt" IS NULL
    WHERE c."deletedAt" IS NULL ${scope}
    GROUP BY c.id, c.name, c.university ORDER BY c.name`;
  res.json(rows);
}));

const stuQuery = pageQuery.extend({ q: z.string().trim().max(100).optional(), stage: z.string().max(40).optional() });
router.get("/docs/colleges/:id/students", docsView, validate({ query: stuQuery }), asyncHandler(async (req, res) => {
  const collegeId = Number(req.params.id);
  if (!Number.isInteger(collegeId)) throw badRequest("Invalid college");
  const q = vq<z.infer<typeof stuQuery>>(req);
  const and: Prisma.StudentWhereInput[] = [{ deletedAt: null, profile: { is: { collegeId } } }, studentScope(req.user!)];
  if (q.q) { const c = { contains: q.q, mode: "insensitive" as const }; and.push({ OR: [{ registrationId: c }, { profile: { is: { OR: [{ fullName: c }, { mobile: { contains: q.q } }] } } }] }); }
  const where = { AND: and };
  const [items, total] = await Promise.all([
    prisma.student.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q), select: { id: true, registrationId: true, status: true, profile: { select: { fullName: true, mobile: true } }, finalApplication: { select: { status: true, applicationRef: true, submittedAt: true, infoSubmittedAt: true, data: true } } } }),
    prisma.student.count({ where }),
  ]);
  const ids = items.map((i) => i.id);
  const docCounts = await prisma.uploadedDocument.groupBy({ by: ["studentId", "verificationStatus"], where: { studentId: { in: ids }, slot: { not: null }, deletedAt: null }, _count: { _all: true } });
  const dc = new Map<string, Record<string, number>>();
  for (const g of docCounts) dc.set(g.studentId, { ...(dc.get(g.studentId) ?? {}), [g.verificationStatus]: g._count._all });
  res.json(plain(paged(items.map((s) => ({ id: s.id, registrationId: s.registrationId, fullName: s.profile?.fullName, mobile: s.profile?.mobile, registered: s.status === "REGISTERED", applicationRef: s.finalApplication?.applicationRef ?? null, stage: s.status === "REGISTERED" ? stageLabel(s.finalApplication as any, false) : "Not registered", submittedAt: s.finalApplication?.submittedAt ?? null, docs: dc.get(s.id) ?? {} })), total, q)));
}));

router.get("/docs/students/:id", docsView, validate({ params: idParam }), asyncHandler(async (req, res) => {
  await assertStudentAccess(req.user!, req.params.id);
  const s = await prisma.student.findUniqueOrThrow({ where: { id: req.params.id }, include: { profile: { include: { college: true, course: true } }, finalApplication: { include: { versions: { orderBy: { version: "desc" }, select: { version: true, note: true, createdAt: true, submittedById: true } } } }, payments: { orderBy: { createdAt: "desc" }, include: { reviews: { orderBy: { createdAt: "asc" } } } } } });
  const docs = await prisma.uploadedDocument.findMany({ where: { studentId: s.id, slot: { not: null } }, orderBy: [{ slot: "asc" }, { version: "desc" }] });
  const logs = await prisma.documentAccessLog.findMany({ where: { documentId: { in: docs.map((d) => d.id) } }, orderBy: { createdAt: "desc" }, take: 60 });
  const app = s.finalApplication;
  res.json(plain({
    student: { id: s.id, registrationId: s.registrationId, status: s.status, fullName: s.profile?.fullName, mobile: s.profile?.mobile, college: s.profile?.college?.name, course: s.profile?.course?.name },
    application: app && { status: app.status, applicationRef: app.applicationRef, version: app.currentVersion, infoSubmittedAt: app.infoSubmittedAt, submittedAt: app.submittedAt, remarks: app.adminRemarks, stage: stageLabel(app, false), versions: app.versions },
    form: app ? presentForm(app.data as FormData, true) : {},
    documents: DOC_SLOTS.map((sl) => {
      const all = docs.filter((d) => d.slot === sl.key).map((d) => ({ id: d.id, name: d.originalName, sizeKb: Math.round((d.sizeBytes / 1024) * 10) / 10, mimeType: d.mimeType, status: d.verificationStatus, remarks: d.remarks, reupload: d.reuploadRequested, version: d.version, uploadedAt: d.createdAt, current: !d.deletedAt }));
      return { key: sl.key, label: sl.label, required: sl.required, current: all.find((d) => d.current) ?? null, history: all.filter((d) => !d.current) };
    }),
    summary: await documentSummary(s.id),
    payments: s.payments.filter((p) => p.method === "QR").map((p) => ({ id: p.id, referenceId: p.referenceId, status: p.status, utr: p.utr, amount: p.amount, submittedAt: p.submittedAt, reviews: p.reviews })),
    accessLog: logs,
  }));
}));

router.get("/docs/documents/:docId/file", docsView, validate({ params: z.object({ docId: z.string().min(10).max(60) }) }), asyncHandler(async (req, res) => {
  const d = await prisma.uploadedDocument.findUnique({ where: { id: req.params.docId } });
  if (!d || !d.slot) throw notFound();
  await assertStudentAccess(req.user!, d.studentId);
  await prisma.documentAccessLog.create({ data: { documentId: d.id, userId: req.user!.id, action: req.query.download === "1" ? "DOWNLOAD" : "VIEW", ipAddress: req.ip } });
  send(res, await storage.get(d.storageKey), d.mimeType, d.originalName, req.query.download === "1");
}));

router.post(
  "/docs/documents/:docId/review", requirePermission("documents.verify", "documents.manage"),
  validate({ params: z.object({ docId: z.string().min(10).max(60) }), body: z.object({ action: z.enum(["VERIFY", "REJECT", "REUPLOAD"]), remarks: z.string().trim().max(300).optional() }).refine((b) => b.action === "VERIFY" || (b.remarks && b.remarks.length >= 3), { message: "Add a remark explaining what is wrong", path: ["remarks"] }) }),
  asyncHandler(async (req, res) => {
    const d = await prisma.uploadedDocument.findUnique({ where: { id: req.params.docId } });
    if (!d || !d.slot || d.deletedAt) throw notFound("Only the current version of a document can be reviewed");
    await assertStudentAccess(req.user!, d.studentId);
    const verified = req.body.action === "VERIFY";
    await prisma.$transaction([
      prisma.uploadedDocument.update({ where: { id: d.id }, data: { verificationStatus: verified ? "VERIFIED" : "REJECTED", reuploadRequested: req.body.action === "REUPLOAD", remarks: req.body.remarks ?? null, verifiedById: req.user!.id, verifiedAt: new Date() } }),
      prisma.documentAccessLog.create({ data: { documentId: d.id, userId: req.user!.id, action: verified ? "VERIFY" : "REJECT", ipAddress: req.ip } }),
    ]);
    await audit(req, { action: `document.${req.body.action.toLowerCase()}`, entity: "UploadedDocument", entityId: d.id, details: { slot: d.slot, remarks: req.body.remarks } });
    if (!verified) await notifyStudent(d.studentId, { type: NotificationType.DOCUMENTS_REQUIRED, title: "Document needs your attention", message: `${DOC_SLOTS.find((x) => x.key === d.slot)?.label ?? "A document"}: ${req.body.remarks}. Please upload a corrected file.` });
    res.json({ ok: true });
  })
);

router.post(
  "/docs/students/:id/application-status", requirePermission("applications.manage", "documents.verify", "documents.manage"),
  validate({ params: idParam, body: z.object({ status: z.enum(["UNDER_REVIEW", "CORRECTION_REQUIRED", "DOCUMENTS_VERIFIED", "APPROVED", "REJECTED"]), remarks: z.string().trim().max(500).optional() }).refine((b) => !["CORRECTION_REQUIRED", "REJECTED"].includes(b.status) || (b.remarks && b.remarks.length >= 5), { message: "Add remarks for the student", path: ["remarks"] }) }),
  asyncHandler(async (req, res) => {
    await assertStudentAccess(req.user!, req.params.id);
    const app = await prisma.finalApplication.findUnique({ where: { studentId: req.params.id } });
    if (!app || !app.infoSubmittedAt) throw badRequest("This student has not submitted the information form yet");
    if (req.body.status !== "CORRECTION_REQUIRED" && !app.submittedAt) throw badRequest("The student has not completed the final submission yet");
    if (req.body.status === "DOCUMENTS_VERIFIED" || req.body.status === "APPROVED") {
      const sum = await documentSummary(req.params.id);
      const unapproved = DOC_SLOTS.filter((s) => s.required).length - sum.approved;
      if (unapproved > 0 && sum.missing.length === 0 && req.body.status === "DOCUMENTS_VERIFIED") {
        const pending = await prisma.uploadedDocument.count({ where: { studentId: req.params.id, slot: { not: null }, deletedAt: null, verificationStatus: { not: "VERIFIED" } } });
        if (pending) throw badRequest(`${pending} document(s) are not approved yet`);
      }
    }
    await prisma.finalApplication.update({ where: { id: app.id }, data: { status: req.body.status, adminRemarks: req.body.remarks ?? null, reviewedById: req.user!.id, reviewedAt: new Date() } });
    await audit(req, { action: "application.status", entity: "FinalApplication", entityId: app.id, details: { status: req.body.status, remarks: req.body.remarks } });
    await notifyStudent(req.params.id, { type: NotificationType.APPLICATION_UPDATE, title: "Application status updated", message: `Your application ${app.applicationRef} is now: ${req.body.status.replace(/_/g, " ").toLowerCase()}.${req.body.remarks ? " " + req.body.remarks : ""}` });
    res.json({ ok: true });
  })
);

router.get("/docs/students/:id/info.pdf", docsView, validate({ params: idParam }), asyncHandler(async (req, res) => {
  await assertStudentAccess(req.user!, req.params.id);
  const { pdf, fileName } = await renderInfoPdf(req.params.id);
  send(res, pdf, "application/pdf", fileName, req.query.download === "1");
}));

router.get("/docs/students/:id/documents.zip", docsView, validate({ params: idParam }), asyncHandler(async (req, res) => {
  await assertStudentAccess(req.user!, req.params.id);
  const s = await prisma.student.findUniqueOrThrow({ where: { id: req.params.id }, select: { registrationId: true, profile: { select: { fullName: true } } } });
  const docs = await prisma.uploadedDocument.findMany({ where: { studentId: req.params.id, slot: { not: null }, deletedAt: null } });
  const base = safeFileName(`${s.registrationId ?? "student"}-${s.profile?.fullName ?? ""}`);
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${base}-documents.zip"`);
  const zip = archiver("zip", { zlib: { level: 6 } });
  zip.on("error", () => res.destroy());
  zip.pipe(res);
  for (const d of docs) {
    zip.append(await storage.get(d.storageKey), { name: `${d.slot}_${safeFileName(d.originalName)}` });
    await prisma.documentAccessLog.create({ data: { documentId: d.id, userId: req.user!.id, action: "DOWNLOAD", ipAddress: req.ip } });
  }
  try { const { pdf } = await renderInfoPdf(req.params.id); zip.append(pdf, { name: "Application-Information.pdf" }); } catch { /* information not submitted yet */ }
  await audit(req, { action: "documents.zip", entity: "Student", entityId: req.params.id, details: { files: docs.length } });
  await zip.finalize();
}));

export default router;
