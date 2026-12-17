import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, emptyToUndef, idParam, notFound, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { audit } from "../../lib/audit";
import bcrypt from "bcryptjs";
import { randomPassword } from "../../lib/crypto";
import { conflict } from "../../lib/http";
import { BCRYPT_ROUNDS, roleId } from "../../services/students";
import { requirePermission, requireSuperAdmin } from "../../middleware/auth";
import { notifyUsers, NotificationType } from "../../services/notify";

// ───────────────────────── Scholarships ─────────────────────────
export const scholarships = Router();

const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess(emptyToUndef, s.optional());
const scholarshipBody = z.object({
  name: z.string().trim().min(3).max(200),
  provider: z.string().trim().min(2).max(200),
  category: z.enum(["PRIVATE", "COLLEGE", "CORPORATE", "MERIT_BASED", "NEED_BASED", "INSTITUTIONAL"]),
  eligibility: z.string().trim().min(3).max(3000),
  requiredDocuments: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  deadline: opt(z.coerce.date()),
  amount: opt(z.coerce.number().min(0).max(1e9)),
  seats: opt(z.coerce.number().int().min(1).max(1e6)),
  terms: opt(z.string().trim().max(5000)),
  applicationLink: opt(z.string().trim().url().max(500)),
  status: z.enum(["ACTIVE", "CLOSED", "UPCOMING"]).default("ACTIVE"),
  academicYearId: opt(z.coerce.number().int()),
  notifyStudents: z.boolean().optional(),
});

scholarships.get(
  "/",
  requirePermission("scholarships.manage", "applications.manage", "results.update", "students.view"),
  validate({ query: pageQuery.extend({ q: z.string().trim().max(100).optional(), status: z.enum(["ACTIVE", "CLOSED", "UPCOMING"]).optional(), category: z.string().optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where: any = {
      deletedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.category ? { category: q.category } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { provider: { contains: q.q, mode: "insensitive" } }] } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.scholarship.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q), include: { _count: { select: { applications: true } } } }),
      prisma.scholarship.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

scholarships.post(
  "/",
  requirePermission("scholarships.manage"),
  validate({ body: scholarshipBody }),
  asyncHandler(async (req, res) => {
    const { notifyStudents, ...data } = req.body;
    const s = await prisma.scholarship.create({ data });
    await audit(req, { action: "scholarship.create", entity: "Scholarship", entityId: s.id, details: { name: s.name } });
    if (notifyStudents && s.status === "ACTIVE") {
      const users = await prisma.student.findMany({ where: { status: "REGISTERED", deletedAt: null, user: { isActive: true } }, select: { userId: true } });
      await notifyUsers(users.map((u) => u.userId), {
        type: NotificationType.NEW_SCHOLARSHIP,
        title: "New scholarship available",
        message: `${s.name} by ${s.provider} is now open.${s.deadline ? ` Last date: ${s.deadline.toLocaleDateString("en-IN")}.` : ""}`,
        data: { scholarshipId: s.id },
      });
    }
    res.status(201).json(plain(s));
  })
);

scholarships.patch(
  "/:id",
  requirePermission("scholarships.manage"),
  validate({ params: idParam, body: scholarshipBody.partial() }),
  asyncHandler(async (req, res) => {
    const exists = await prisma.scholarship.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!exists) throw notFound();
    const { notifyStudents, ...data } = req.body;
    const s = await prisma.scholarship.update({ where: { id: exists.id }, data });
    await audit(req, { action: "scholarship.update", entity: "Scholarship", entityId: s.id, details: { fields: Object.keys(data) } });
    res.json(plain(s));
  })
);

scholarships.delete(
  "/:id",
  requirePermission("scholarships.manage"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const exists = await prisma.scholarship.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!exists) throw notFound();
    await prisma.scholarship.update({ where: { id: exists.id }, data: { deletedAt: new Date(), status: "CLOSED" } });
    await audit(req, { action: "scholarship.delete", entity: "Scholarship", entityId: exists.id });
    res.json({ ok: true });
  })
);

// ───────────────────────── Colleges ─────────────────────────
export const colleges = Router();

const collegeBody = z.object({
  name: z.string().trim().min(3).max(200),
  university: opt(z.string().trim().max(200)),
  district: opt(z.string().trim().max(80)),
  state: opt(z.string().trim().max(80)),
  contactPerson: opt(z.string().trim().max(100)),
  contactEmail: opt(z.string().trim().toLowerCase().email().max(120)),
  contactPhone: opt(z.string().trim().max(20)),
  agreementDate: opt(z.coerce.date()),
  isActive: z.boolean().optional(),
});

colleges.get(
  "/",
  asyncHandler(async (req, res) => {
    const rows = await prisma.$queryRaw<any[]>`
      SELECT c.id, c.name, c.university, c.district, c.state, c."isActive", c."isDemo", c."contactPerson", c."contactEmail", c."contactPhone", c."agreementDate",
        (SELECT count(*)::int FROM "User" u WHERE c.id = ANY(u."collegeScope") AND u."roleId" = (SELECT id FROM "Role" WHERE name = 'COLLEGE') AND u."deletedAt" IS NULL) AS logins,
        count(DISTINCT s.id)::int AS students,
        count(DISTINCT s.id) FILTER (WHERE s.status = 'REGISTERED')::int AS registered,
        count(DISTINCT a."studentId") FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded
      FROM "College" c
      LEFT JOIN "StudentProfile" sp ON sp."collegeId" = c.id
      LEFT JOIN "Student" s ON s.id = sp."studentId" AND s."deletedAt" IS NULL
      LEFT JOIN "ScholarshipApplication" a ON a."studentId" = s.id
      LEFT JOIN "ScholarshipAward" aw ON aw."applicationId" = a.id
      WHERE c."deletedAt" IS NULL
      GROUP BY c.id ORDER BY c.name`;
    const u = req.user!;
    res.json(plain(u.role === "SUPER_ADMIN" || u.collegeScope.length === 0 ? rows : rows.filter((r) => u.collegeScope.includes(r.id))));
  })
);

colleges.post(
  "/",
  requirePermission("colleges.manage"),
  validate({ body: collegeBody }),
  asyncHandler(async (req, res) => {
    const c = await prisma.college.create({ data: req.body });
    await audit(req, { action: "college.create", entity: "College", entityId: String(c.id), details: { name: c.name } });
    res.status(201).json(c);
  })
);

colleges.patch(
  "/:id",
  requirePermission("colleges.manage"),
  validate({ params: z.object({ id: z.coerce.number().int() }), body: collegeBody.partial() }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const c = await prisma.college.update({ where: { id }, data: req.body });
    await audit(req, { action: "college.update", entity: "College", entityId: String(id), details: { fields: Object.keys(req.body) } });
    res.json(c);
  })
);

// ── College portal logins (Super Admin only). One college = one or more logins that see ONLY that college. ──
const collegeLoginSelect = { id: true, loginId: true, fullName: true, email: true, mobile: true, isActive: true, lastLoginAt: true, createdAt: true } as const;
const collegeIdParam = z.object({ id: z.coerce.number().int() });

colleges.get(
  "/:id/users",
  requireSuperAdmin,
  validate({ params: collegeIdParam }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const users = await prisma.user.findMany({ where: { role: { name: "COLLEGE" }, collegeScope: { has: id }, deletedAt: null }, orderBy: { createdAt: "desc" }, select: collegeLoginSelect });
    res.json(plain(users));
  })
);

colleges.post(
  "/:id/users",
  requireSuperAdmin,
  validate({
    params: collegeIdParam,
    body: z.object({
      loginId: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{4,30}$/, "Login ID: 4–30 letters, digits, - or _"),
      fullName: z.string().trim().min(2).max(100),
      email: z.string().trim().toLowerCase().email().optional(),
      mobile: z.string().trim().regex(/^[6-9]\d{9}$/).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const college = await prisma.college.findFirst({ where: { id, deletedAt: null } });
    if (!college) throw notFound("College not found");
    const b = req.body;
    if (await prisma.user.findFirst({ where: { loginId: { equals: b.loginId, mode: "insensitive" } } })) throw conflict("This login ID is already taken");
    const tempPassword = randomPassword();
    const user = await prisma.user.create({
      data: { loginId: b.loginId, fullName: b.fullName, email: b.email, mobile: b.mobile, collegeScope: [id], passwordHash: await bcrypt.hash(tempPassword, BCRYPT_ROUNDS), mustChangePassword: true, roleId: await roleId("COLLEGE") },
      select: collegeLoginSelect,
    });
    await audit(req, { action: "college.login_create", entity: "User", entityId: user.id, details: { loginId: b.loginId, collegeId: id } });
    res.status(201).json({ ...plain(user), tempPassword });
  })
);

colleges.patch(
  "/users/:userId",
  requireSuperAdmin,
  validate({ params: z.object({ userId: z.string().uuid() }), body: z.object({ isActive: z.boolean() }) }),
  asyncHandler(async (req, res) => {
    const t = await prisma.user.findFirst({ where: { id: req.params.userId, deletedAt: null, role: { name: "COLLEGE" } } });
    if (!t) throw notFound();
    const u = await prisma.user.update({ where: { id: t.id }, data: { isActive: req.body.isActive, tokenVersion: { increment: 1 } }, select: collegeLoginSelect });
    await audit(req, { action: "college.login_update", entity: "User", entityId: t.id, details: { isActive: req.body.isActive } });
    res.json(plain(u));
  })
);

colleges.post(
  "/users/:userId/reset-password",
  requireSuperAdmin,
  validate({ params: z.object({ userId: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const t = await prisma.user.findFirst({ where: { id: req.params.userId, deletedAt: null, role: { name: "COLLEGE" } } });
    if (!t) throw notFound();
    const tempPassword = randomPassword();
    await prisma.user.update({ where: { id: t.id }, data: { passwordHash: await bcrypt.hash(tempPassword, BCRYPT_ROUNDS), mustChangePassword: true, tokenVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null } });
    await audit(req, { action: "college.login_reset_password", entity: "User", entityId: t.id });
    res.json({ tempPassword });
  })
);

colleges.delete(
  "/:id",
  requireSuperAdmin,
  validate({ params: z.object({ id: z.coerce.number().int() }) }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const used = await prisma.studentProfile.count({ where: { collegeId: id } });
    if (used) throw badRequest("This college has students. Deactivate it instead of deleting.");
    await prisma.college.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await audit(req, { action: "college.delete", entity: "College", entityId: String(id) });
    res.json({ ok: true });
  })
);

// ───────────────────────── Courses & academic years ─────────────────────────
export const reference = Router();

reference.get("/courses", asyncHandler(async (_req, res) => res.json(await prisma.course.findMany({ orderBy: { name: "asc" } }))));

reference.post(
  "/courses",
  requirePermission("colleges.manage"),
  validate({ body: z.object({ name: z.string().trim().min(2).max(120) }) }),
  asyncHandler(async (req, res) => res.status(201).json(await prisma.course.create({ data: req.body })))
);

reference.get("/academic-years", asyncHandler(async (_req, res) => res.json(plain(await prisma.academicYear.findMany({ orderBy: { startDate: "desc" } })))));

reference.post(
  "/academic-years",
  requireSuperAdmin,
  validate({
    body: z.object({
      label: z.string().trim().regex(/^\d{4}-\d{2}$/, "Use the format 2025-26"),
      startDate: z.coerce.date(),
      endDate: z.coerce.date(),
      isCurrent: z.boolean().default(false),
    }),
  }),
  asyncHandler(async (req, res) => {
    const year = await prisma.$transaction(async (tx) => {
      if (req.body.isCurrent) await tx.academicYear.updateMany({ data: { isCurrent: false } });
      return tx.academicYear.create({ data: req.body });
    });
    await audit(req, { action: "academic_year.create", entity: "AcademicYear", entityId: String(year.id), details: { label: year.label } });
    res.status(201).json(plain(year));
  })
);

reference.post(
  "/academic-years/:id/current",
  requireSuperAdmin,
  validate({ params: z.object({ id: z.coerce.number().int() }) }),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await prisma.$transaction([prisma.academicYear.updateMany({ data: { isCurrent: false } }), prisma.academicYear.update({ where: { id }, data: { isCurrent: true } })]);
    await audit(req, { action: "academic_year.set_current", entity: "AcademicYear", entityId: String(id) });
    res.json({ ok: true });
  })
);
