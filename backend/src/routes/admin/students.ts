import { Router } from "express";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import { z } from "zod";
import { prisma, Prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, idParam, notFound, validate, vq, conflict } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { randomPassword } from "../../lib/crypto";
import { audit } from "../../lib/audit";
import { assertStudentAccess, requirePermission, requireSuperAdmin, studentScope } from "../../middleware/auth";
import { uploadSpreadsheet } from "../../lib/files";
import { BCRYPT_ROUNDS, createStudentAccount, findPotentialDuplicates, missingProfileFields, profileSchema, serializeProfile, upsertProfile } from "../../services/students";
import { buildReport, reportQuery, sendReport } from "../../services/reports";
import { finalizeRegistration } from "../../services/payments";

const router = Router();

const listQuery = pageQuery.extend({
  q: z.string().trim().max(100).optional(),
  collegeId: z.coerce.number().int().optional(),
  courseId: z.coerce.number().int().optional(),
  academicYearId: z.coerce.number().int().optional(),
  district: z.string().trim().max(80).optional(),
  status: z.enum(["DRAFT", "SUBMITTED", "REGISTERED"]).optional(),
  scholarshipStatus: z.enum(["APPLIED", "UNDER_REVIEW", "APPROVED", "REJECTED", "AWARDED", "PAYMENT_RECEIVED", "NONE"]).optional(),
  active: z.enum(["true", "false"]).optional(),
});

router.get(
  "/",
  requirePermission("students.view"),
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<z.infer<typeof listQuery>>(req);
    const and: Prisma.StudentWhereInput[] = [{ deletedAt: null }, studentScope(req.user!)];
    if (q.status) and.push({ status: q.status });
    if (q.academicYearId) and.push({ academicYearId: q.academicYearId });
    if (q.active) and.push({ user: { isActive: q.active === "true" } });
    const profile: Prisma.StudentProfileWhereInput = {};
    if (q.collegeId) profile.collegeId = q.collegeId;
    if (q.courseId) profile.courseId = q.courseId;
    if (q.district) profile.district = { equals: q.district, mode: "insensitive" };
    if (Object.keys(profile).length) and.push({ profile: { is: profile } });
    if (q.scholarshipStatus === "NONE") and.push({ applications: { none: {} } });
    else if (q.scholarshipStatus) and.push({ applications: { some: { status: q.scholarshipStatus } } });
    if (q.q) {
      const c = { contains: q.q, mode: "insensitive" as const };
      and.push({ OR: [{ registrationId: c }, { user: { loginId: c } }, { profile: { is: { OR: [{ fullName: c }, { mobile: c }, { email: c }, { prn: c }, { college: { is: { name: c } } }] } } }] });
    }
    const where: Prisma.StudentWhereInput = { AND: and };
    const [items, total] = await Promise.all([
      prisma.student.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...pageArgs(q),
        select: {
          id: true, registrationId: true, status: true, createdAt: true, isDemo: true,
          user: { select: { loginId: true, isActive: true } },
          profile: { select: { fullName: true, mobile: true, email: true, prn: true, district: true, college: { select: { id: true, name: true } }, course: { select: { name: true } } } },
          payments: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true } },
          _count: { select: { applications: true } },
        },
      }),
      prisma.student.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

router.get(
  "/export",
  requirePermission("students.export"),
  validate({ query: reportQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const report = await buildReport("students", q, req.user!);
    await audit(req, { action: "students.export", entity: "Student", details: { format: q.format, rows: report.rows.length } });
    await sendReport(res, report, q.format === "json" ? "xlsx" : q.format, "students");
  })
);

router.get(
  "/duplicates",
  requirePermission("students.view"),
  asyncHandler(async (req, res) => {
    let groups = await findPotentialDuplicates();
    // Staff restricted to some colleges must not see students outside that scope.
    if (req.user!.role !== "SUPER_ADMIN") {
      const allowed = new Set((await prisma.student.findMany({ where: { id: { in: groups.flatMap((g) => g.ids) }, deletedAt: null, ...studentScope(req.user!) }, select: { id: true } })).map((x) => x.id));
      groups = groups.map((g) => ({ ...g, ids: g.ids.filter((i) => allowed.has(i)) })).filter((g) => g.ids.length > 1).map((g) => ({ ...g, count: g.ids.length }));
    }
    res.json(plain(groups));
  })
);

router.get(
  "/import-template",
  requirePermission("students.create"),
  asyncHandler(async (_req, res) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Students");
    ws.addRow(IMPORT_COLUMNS);
    ws.addRow(["Asha Patil", "9876543210", "asha@example.com", "2004-05-14", "FEMALE", "Near bus stand", "Dharashiv", "Maharashtra", "413501", "Demo College Name", "Demo University", "B.Sc. Computer Science", "Computer Science", 2, 3, "PRN12345", 78.5, 180000]);
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 20));
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="student-import-template.xlsx"');
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  })
);

const IMPORT_COLUMNS = ["fullName", "mobile", "email", "dob", "gender", "address", "district", "state", "pinCode", "college", "universityName", "course", "stream", "currentYear", "semester", "prn", "percentage", "familyIncome"];

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as any;
    if (o.text) return String(o.text).trim();
    if (o.result !== undefined) return String(o.result).trim();
    if (o.richText) return o.richText.map((r: any) => r.text).join("").trim();
  }
  return String(v).trim();
}

router.post(
  "/import",
  requirePermission("students.create"),
  uploadSpreadsheet,
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest("Upload an .xlsx file");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(req.file.buffer as any);
    const ws = wb.worksheets[0];
    if (!ws) throw badRequest("The workbook is empty");
    const header = (ws.getRow(1).values as ExcelJS.CellValue[]).map((v) => cellText(v));
    const col = (name: string) => header.findIndex((h) => h.toLowerCase() === name.toLowerCase());
    if (col("fullName") < 0 || col("mobile") < 0) throw badRequest("Missing required columns: fullName, mobile. Download the template for the exact layout.");
    if (ws.rowCount > 501) throw badRequest("Import at most 500 students at a time");

    const [colleges, courses] = await Promise.all([prisma.college.findMany({ where: { deletedAt: null } }), prisma.course.findMany()]);
    const scope = req.user!.role === "SUPER_ADMIN" ? [] : req.user!.collegeScope;
    const created: Array<{ row: number; loginId: string; fullName: string; tempPassword: string }> = [];
    const errors: Array<{ row: number; error: string }> = [];

    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const get = (n: string) => (col(n) >= 0 ? cellText(row.getCell(col(n)).value) : "");
      if (!get("fullName") && !get("mobile")) continue;
      try {
        const collegeName = get("college");
        const college = collegeName ? colleges.find((c) => c.name.toLowerCase() === collegeName.toLowerCase()) : undefined;
        if (collegeName && !college) throw new Error(`College "${collegeName}" not found — add it under Colleges first`);
        if (scope.length && (!college || !scope.includes(college.id))) throw new Error("College is outside your access scope");
        let course = get("course") ? courses.find((c) => c.name.toLowerCase() === get("course").toLowerCase()) : undefined;
        if (get("course") && !course) {
          course = await prisma.course.create({ data: { name: get("course") } });
          courses.push(course);
        }
        const parsed = profileSchema.parse({
          fullName: get("fullName"), mobile: get("mobile"), email: get("email"), dob: get("dob"), gender: get("gender").toUpperCase(),
          address: get("address"), district: get("district"), state: get("state"), pinCode: get("pinCode"),
          collegeId: college?.id, universityName: get("universityName"), courseId: course?.id, stream: get("stream"),
          currentYear: get("currentYear"), semester: get("semester"), prn: get("prn"), percentage: get("percentage"), familyIncome: get("familyIncome"),
        });
        const tempPassword = randomPassword();
        const { loginId } = await createStudentAccount({ fullName: parsed.fullName, mobile: parsed.mobile, email: parsed.email ?? null, password: tempPassword, mustChangePassword: true, profile: parsed });
        created.push({ row: r, loginId, fullName: parsed.fullName, tempPassword });
      } catch (e: any) {
        const msg = e?.issues ? e.issues.map((i: any) => `${i.path.join(".")}: ${i.message}`).join("; ") : e.message;
        errors.push({ row: r, error: msg });
      }
    }
    await audit(req, { action: "students.import", entity: "Student", details: { created: created.length, errors: errors.length } });
    res.json({ created, errors });
  })
);

router.post(
  "/",
  requirePermission("students.create"),
  validate({ body: profileSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof profileSchema>;
    const scope = req.user!.role === "SUPER_ADMIN" ? [] : req.user!.collegeScope;
    if (scope.length && (!body.collegeId || !scope.includes(body.collegeId))) throw badRequest("You can only add students for your assigned colleges");
    const tempPassword = randomPassword();
    const { student, loginId } = await createStudentAccount({ fullName: body.fullName, mobile: body.mobile, email: body.email ?? null, password: tempPassword, mustChangePassword: true, profile: body });
    await audit(req, { action: "student.create", entity: "Student", entityId: student.id, details: { loginId } });
    // The temporary password is shown ONCE here and is never stored in plain text or in notifications.
    res.status(201).json({ id: student.id, loginId, tempPassword });
  })
);

router.get(
  "/:id",
  requirePermission("students.view"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    await assertStudentAccess(req.user!, req.params.id);
    const s = await prisma.student.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        user: { select: { loginId: true, isActive: true, lastLoginAt: true, email: true, mobile: true } },
        profile: { include: { college: true, course: true } },
        academicYear: true,
        documents: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
        payments: { orderBy: { createdAt: "desc" } },
        certificates: true,
        applications: { orderBy: { updatedAt: "desc" }, include: { scholarship: { select: { id: true, name: true, provider: true } }, award: true, history: { orderBy: { createdAt: "asc" } } } },
      },
    });
    res.json(plain({ ...s, profile: serializeProfile(s.profile), missingFields: missingProfileFields(s.profile as any) }));
  })
);

router.patch(
  "/:id",
  requirePermission("students.edit"),
  validate({ params: idParam, body: profileSchema.partial() }),
  asyncHandler(async (req, res) => {
    await assertStudentAccess(req.user!, req.params.id);
    const s = await prisma.student.findUniqueOrThrow({ where: { id: req.params.id }, include: { profile: true } });
    const body = req.body as Partial<z.infer<typeof profileSchema>>;
    if (body.mobile && body.mobile !== s.profile?.mobile && (await prisma.user.findFirst({ where: { mobile: body.mobile, id: { not: s.userId } } }))) throw conflict("This mobile number is used by another account");
    if (body.email && body.email !== s.profile?.email && (await prisma.user.findFirst({ where: { email: body.email, id: { not: s.userId } } }))) throw conflict("This email is used by another account");
    const scope = req.user!.role === "SUPER_ADMIN" ? [] : req.user!.collegeScope;
    if (scope.length && body.collegeId && !scope.includes(body.collegeId)) throw badRequest("College is outside your access scope");
    const profile = await upsertProfile(s.id, body);
    await prisma.user.update({ where: { id: s.userId }, data: { ...(body.fullName ? { fullName: body.fullName } : {}), ...(body.mobile ? { mobile: body.mobile } : {}), ...(body.email ? { email: body.email } : {}) } });
    const { bankAccountNumber, ...logged } = body;
    await audit(req, { action: "student.update", entity: "Student", entityId: s.id, details: { fields: Object.keys(logged), bankUpdated: Boolean(bankAccountNumber) } });
    res.json(plain({ profile: serializeProfile(profile) }));
  })
);

router.post(
  "/:id/active",
  requireSuperAdmin,
  validate({ params: idParam, body: z.object({ isActive: z.boolean() }) }),
  asyncHandler(async (req, res) => {
    const s = await prisma.student.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!s) throw notFound();
    await prisma.user.update({ where: { id: s.userId }, data: { isActive: req.body.isActive, tokenVersion: { increment: 1 } } });
    await audit(req, { action: req.body.isActive ? "student.activate" : "student.deactivate", entity: "Student", entityId: s.id });
    res.json({ ok: true });
  })
);

router.post(
  "/:id/reset-password",
  requireSuperAdmin,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const s = await prisma.student.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!s) throw notFound();
    const tempPassword = randomPassword();
    await prisma.user.update({ where: { id: s.userId }, data: { passwordHash: await bcrypt.hash(tempPassword, BCRYPT_ROUNDS), mustChangePassword: true, tokenVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null } });
    await audit(req, { action: "student.reset_password", entity: "Student", entityId: s.id });
    res.json({ tempPassword });
  })
);

/** Soft delete — the record, payments and audit trail are retained. */
router.delete(
  "/:id",
  requireSuperAdmin,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const s = await prisma.student.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!s) throw notFound();
    await prisma.$transaction([
      prisma.student.update({ where: { id: s.id }, data: { deletedAt: new Date() } }),
      prisma.user.update({ where: { id: s.userId }, data: { isActive: false, tokenVersion: { increment: 1 } } }),
    ]);
    await audit(req, { action: "student.delete", entity: "Student", entityId: s.id });
    res.json({ ok: true });
  })
);

// ─────────── Document verification ───────────

router.patch(
  "/documents/:docId/verify",
  requirePermission("documents.verify"),
  validate({ params: z.object({ docId: z.string() }), body: z.object({ status: z.enum(["VERIFIED", "REJECTED", "PENDING"]), remarks: z.string().trim().max(300).optional() }) }),
  asyncHandler(async (req, res) => {
    const doc = await prisma.uploadedDocument.findFirst({ where: { id: req.params.docId, deletedAt: null } });
    if (!doc) throw notFound();
    await assertStudentAccess(req.user!, doc.studentId);
    const upd = await prisma.uploadedDocument.update({ where: { id: doc.id }, data: { verificationStatus: req.body.status, remarks: req.body.remarks, verifiedById: req.user!.id, verifiedAt: new Date() } });
    await audit(req, { action: "document.verify", entity: "UploadedDocument", entityId: doc.id, details: { status: req.body.status, type: doc.type } });
    if (req.body.status === "REJECTED") {
      const { notifyStudent, NotificationType } = await import("../../services/notify");
      await notifyStudent(doc.studentId, { type: NotificationType.DOCUMENTS_REQUIRED, title: "A document needs to be re-uploaded", message: `Your ${doc.type.replace(/_/g, " ").toLowerCase()} could not be accepted.${req.body.remarks ? ` Reason: ${req.body.remarks}` : ""} Please upload a clearer copy.` });
    }
    res.json(plain(upd));
  })
);

export default router;
// Re-exported for the certificate module (issue a certificate for an already-paid student).
export { finalizeRegistration };
