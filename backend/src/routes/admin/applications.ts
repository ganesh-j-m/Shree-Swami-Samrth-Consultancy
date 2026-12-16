import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma, Prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, conflict, emptyToUndef, idParam, notFound, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { audit } from "../../lib/audit";
import { assertStudentAccess, requirePermission, requireSuperAdmin, studentScope } from "../../middleware/auth";
import { safeFileName, uploadSingle, validateUpload } from "../../lib/files";
import { storage } from "../../lib/storage";
import { adminVerifyReport, submitAwardForVerification, superApproveReport, updateApplicationStatus } from "../../services/scholarship-flow";
import { notifyStudent, NotificationType } from "../../services/notify";

const router = Router();
const statusEnum = z.enum(["APPLIED", "UNDER_REVIEW", "APPROVED", "REJECTED", "AWARDED", "PAYMENT_RECEIVED"]);
const optDate = z.preprocess(emptyToUndef, z.coerce.date().optional());

router.get(
  "/applications",
  requirePermission("applications.manage", "results.update"),
  validate({
    query: pageQuery.extend({
      q: z.string().trim().max(100).optional(),
      scholarshipId: z.string().optional(),
      status: statusEnum.optional(),
      collegeId: z.coerce.number().int().optional(),
      studentId: z.string().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const and: Prisma.ScholarshipApplicationWhereInput[] = [{ student: { deletedAt: null, ...studentScope(req.user!) } }];
    if (q.scholarshipId) and.push({ scholarshipId: q.scholarshipId });
    if (q.status) and.push({ status: q.status });
    if (q.studentId) and.push({ studentId: q.studentId });
    if (q.collegeId) and.push({ student: { profile: { is: { collegeId: q.collegeId } } } });
    if (q.q) {
      const c = { contains: q.q, mode: "insensitive" as const };
      and.push({ OR: [{ student: { registrationId: c } }, { student: { profile: { is: { OR: [{ fullName: c }, { mobile: c }, { prn: c }] } } } }, { scholarship: { name: c } }] });
    }
    const where = { AND: and };
    const [items, total] = await Promise.all([
      prisma.scholarshipApplication.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        ...pageArgs(q),
        include: {
          scholarship: { select: { id: true, name: true, provider: true, amount: true } },
          student: { select: { id: true, registrationId: true, profile: { select: { fullName: true, mobile: true, college: { select: { name: true } } } } } },
          award: { select: { id: true, amount: true, awardDate: true, verificationStatus: true } },
        },
      }),
      prisma.scholarshipApplication.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

router.get(
  "/applications/:id",
  requirePermission("applications.manage", "results.update"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const app = await prisma.scholarshipApplication.findUnique({
      where: { id: req.params.id },
      include: {
        scholarship: true,
        student: { select: { id: true, registrationId: true, profile: { select: { fullName: true, mobile: true } } } },
        award: true,
        history: { orderBy: { createdAt: "asc" } },
        verifications: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!app) throw notFound();
    await assertStudentAccess(req.user!, app.studentId);
    res.json(plain(app));
  })
);

/** Staff registers a student for a scholarship (e.g. applied offline on the student's behalf). */
router.post(
  "/applications",
  requirePermission("applications.manage"),
  validate({ body: z.object({ studentId: z.string(), scholarshipId: z.string() }) }),
  asyncHandler(async (req, res) => {
    const { studentId, scholarshipId } = req.body;
    await assertStudentAccess(req.user!, studentId);
    const [student, sch, dup] = await Promise.all([
      prisma.student.findUnique({ where: { id: studentId } }),
      prisma.scholarship.findFirst({ where: { id: scholarshipId, deletedAt: null } }),
      prisma.scholarshipApplication.findUnique({ where: { studentId_scholarshipId: { studentId, scholarshipId } } }),
    ]);
    if (!student || !sch) throw notFound("Student or scholarship not found");
    if (student.status !== "REGISTERED") throw badRequest("Student must complete registration (fee paid) first");
    if (dup) throw conflict("This student has already applied for this scholarship", "ALREADY_APPLIED");
    const app = await prisma.$transaction(async (tx) => {
      const a = await tx.scholarshipApplication.create({ data: { studentId, scholarshipId, updatedById: req.user!.id } });
      await tx.applicationStatusHistory.create({ data: { applicationId: a.id, toStatus: "APPLIED", remarks: "Registered by staff", changedById: req.user!.id } });
      await audit(req, { action: "application.create", entity: "ScholarshipApplication", entityId: a.id, details: { studentId, scholarshipId } }, tx);
      return a;
    });
    await notifyStudent(studentId, { type: NotificationType.APPLICATION_UPDATE, title: "Application recorded", message: `Your application for "${sch.name}" has been recorded by our team.` });
    res.status(201).json(plain(app));
  })
);

router.patch(
  "/applications/:id/status",
  requirePermission("results.update"),
  validate({
    params: idParam,
    body: z.object({
      status: statusEnum,
      remarks: z.preprocess(emptyToUndef, z.string().trim().max(500).optional()),
      amount: z.preprocess(emptyToUndef, z.coerce.number().positive().max(1e9).optional()),
      awardDate: optDate,
      awardLetterDocId: z.preprocess(emptyToUndef, z.string().optional()),
    }),
  }),
  asyncHandler(async (req, res) => {
    const app = await prisma.scholarshipApplication.findUnique({ where: { id: req.params.id }, select: { studentId: true } });
    if (!app) throw notFound();
    await assertStudentAccess(req.user!, app.studentId);
    const result = await updateApplicationStatus(req, { applicationId: req.params.id, ...req.body });
    res.json(plain(result));
  })
);

/** Upload an award letter / proof for an application (staff). Returns the document id to attach when updating the status. */
router.post(
  "/applications/:id/award-letter",
  requirePermission("results.update"),
  uploadSingle,
  asyncHandler(async (req, res) => {
    const app = await prisma.scholarshipApplication.findUnique({ where: { id: req.params.id } });
    if (!app) throw notFound();
    await assertStudentAccess(req.user!, app.studentId);
    const { mime, ext, size } = validateUpload(req.file);
    const key = `students/${app.studentId}/${randomUUID()}.${ext}`;
    await storage.put(key, req.file!.buffer, mime);
    const doc = await prisma.uploadedDocument.create({
      data: { studentId: app.studentId, type: "AWARD_EVIDENCE", originalName: safeFileName(req.file!.originalname), storageKey: key, mimeType: mime, sizeBytes: size, uploadedById: req.user!.id, verificationStatus: "VERIFIED", verifiedById: req.user!.id, verifiedAt: new Date() },
      select: { id: true, originalName: true },
    });
    await audit(req, { action: "award.letter_upload", entity: "ScholarshipApplication", entityId: app.id, details: { documentId: doc.id } });
    res.status(201).json(doc);
  })
);

/** Staff-recorded award → send into the verification gate so it can count in public statistics. */
router.post(
  "/awards/:id/submit-for-approval",
  requirePermission("results.update"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const award = await prisma.scholarshipAward.findUnique({ where: { id: req.params.id }, include: { application: true } });
    if (!award) throw notFound();
    await assertStudentAccess(req.user!, award.application.studentId);
    res.status(201).json(plain(await submitAwardForVerification(req, award.id)));
  })
);

// ─────────── Scholarship confirmation workflow ───────────

router.get(
  "/verifications",
  requirePermission("awards.verify", "results.update"),
  validate({ query: pageQuery.extend({ status: z.enum(["REPORTED", "ADMIN_VERIFIED", "APPROVED", "REJECTED"]).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where: Prisma.ScholarshipVerificationWhereInput = {
      ...(q.status ? { status: q.status } : { status: { in: ["REPORTED", "ADMIN_VERIFIED"] } }),
      application: { student: { deletedAt: null, ...studentScope(req.user!) } },
    };
    const [items, total] = await Promise.all([
      prisma.scholarshipVerification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...pageArgs(q),
        include: { application: { include: { scholarship: { select: { name: true, provider: true } }, student: { select: { id: true, registrationId: true, profile: { select: { fullName: true, mobile: true, college: { select: { name: true } } } } } }, award: true } } },
      }),
      prisma.scholarshipVerification.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

router.post(
  "/verifications/:id/verify",
  requirePermission("awards.verify"),
  validate({ params: idParam, body: z.object({ decision: z.enum(["VERIFY", "REJECT"]), note: z.string().trim().max(500).optional() }) }),
  asyncHandler(async (req, res) => {
    const v = await prisma.scholarshipVerification.findUnique({ where: { id: req.params.id }, include: { application: true } });
    if (!v) throw notFound();
    await assertStudentAccess(req.user!, v.application.studentId);
    res.json(plain(await adminVerifyReport(req, v.id, req.body.decision, req.body.note)));
  })
);

router.post(
  "/verifications/:id/approve",
  requireSuperAdmin,
  validate({ params: idParam, body: z.object({ decision: z.enum(["APPROVE", "REJECT"]), note: z.string().trim().max(500).optional() }) }),
  asyncHandler(async (req, res) => {
    await superApproveReport(req, req.params.id, req.body.decision, req.body.note);
    res.json({ ok: true });
  })
);

export default router;
