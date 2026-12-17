import { Router } from "express";
import ExcelJS from "exceljs";
import { z } from "zod";
import { prisma, Prisma } from "../lib/prisma";
import { asyncHandler, forbidden, notFound, validate, vq } from "../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../lib/pagination";
import { authenticate, enforcePasswordChange, requireRole } from "../middleware/auth";

/**
 * College portal API. A college login sees ONLY the students of its own college and NEVER any money
 * (payments, fees, income, bank details, scholarship amounts). Isolation is enforced here, server-side:
 * the college id always comes from the session (User.collegeScope), never from the request.
 */
const router = Router();
router.use(authenticate, requireRole("COLLEGE"), enforcePasswordChange);
router.use((req, _res, next) => {
  if (req.user!.collegeScope.length !== 1) return next(forbidden("This login is not linked to a college"));
  next();
});

const cid = (req: any): number => req.user.collegeScope[0];
const base = (req: any): Prisma.StudentWhereInput => ({ deletedAt: null, profile: { is: { collegeId: cid(req) } } });

router.get(
  "/me",
  asyncHandler(async (req, res) => {
    const c = await prisma.college.findFirst({ where: { id: cid(req), deletedAt: null }, select: { id: true, name: true, university: true, district: true, state: true, agreementDate: true, contactPerson: true } });
    if (!c) throw notFound("College not found");
    res.json(plain(c));
  })
);

router.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const w = base(req);
    const [total, registered, submitted, draft, certs, appsByStatus, courses, recent] = await Promise.all([
      prisma.student.count({ where: w }),
      prisma.student.count({ where: { ...w, status: "REGISTERED" } }),
      prisma.student.count({ where: { ...w, status: "SUBMITTED" } }),
      prisma.student.count({ where: { ...w, status: "DRAFT" } }),
      prisma.certificate.count({ where: { student: w } }),
      prisma.scholarshipApplication.groupBy({ by: ["status"], where: { student: w }, _count: { _all: true } }),
      prisma.studentProfile.groupBy({ by: ["courseId"], where: { collegeId: cid(req), student: { deletedAt: null } }, _count: { _all: true } }),
      prisma.$queryRaw<any[]>`
        SELECT to_char(date_trunc('month', s."createdAt"), 'Mon YY') AS month, date_trunc('month', s."createdAt") AS m, count(*)::int AS students
        FROM "Student" s JOIN "StudentProfile" sp ON sp."studentId" = s.id
        WHERE sp."collegeId" = ${cid(req)} AND s."deletedAt" IS NULL AND s."createdAt" > now() - interval '6 months'
        GROUP BY 1, 2 ORDER BY m`,
    ]);
    const courseRows = await prisma.course.findMany({ where: { id: { in: courses.map((c) => c.courseId).filter((x): x is number => !!x) } }, select: { id: true, name: true } });
    const cname = new Map(courseRows.map((c) => [c.id, c.name]));
    const statusMap = Object.fromEntries(appsByStatus.map((a) => [a.status, a._count._all]));
    const awardedStudents = await prisma.scholarshipApplication.findMany({ where: { student: w, award: { verificationStatus: "APPROVED" } }, distinct: ["studentId"], select: { studentId: true } });
    res.json(
      plain({
        students: { total, registered, submitted, draft },
        certificates: certs,
        awardedStudents: awardedStudents.length,
        applications: { total: appsByStatus.reduce((a, b) => a + b._count._all, 0), byStatus: statusMap },
        byCourse: courses.map((c) => ({ course: c.courseId ? cname.get(c.courseId) ?? "Other" : "Not set", students: c._count._all })).sort((a, b) => b.students - a.students),
        monthly: recent.map((r) => ({ month: r.month, students: r.students })),
      })
    );
  })
);

const listQuery = pageQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["DRAFT", "SUBMITTED", "REGISTERED"]).optional(),
});

function studentWhere(req: any, q: z.infer<typeof listQuery>): Prisma.StudentWhereInput {
  const and: Prisma.StudentWhereInput[] = [base(req)];
  if (q.status) and.push({ status: q.status });
  if (q.q) {
    and.push({ OR: [{ registrationId: { contains: q.q, mode: "insensitive" } }, { profile: { is: { OR: [{ fullName: { contains: q.q, mode: "insensitive" } }, { mobile: { contains: q.q } }, { prn: { contains: q.q, mode: "insensitive" } }] } } }] });
  }
  return { AND: and };
}

const studentSelect = {
  id: true, registrationId: true, status: true, registeredAt: true, createdAt: true,
  profile: { select: { fullName: true, mobile: true, email: true, gender: true, prn: true, currentYear: true, stream: true, course: { select: { name: true } } } },
  _count: { select: { applications: true } },
} as const;

const shape = (s: any) => ({
  id: s.id, registrationId: s.registrationId, status: s.status, registeredAt: s.registeredAt, createdAt: s.createdAt,
  fullName: s.profile?.fullName ?? "", mobile: s.profile?.mobile ?? "", email: s.profile?.email ?? "", gender: s.profile?.gender ?? null,
  prn: s.profile?.prn ?? "", year: s.profile?.currentYear ?? null, stream: s.profile?.stream ?? "", course: s.profile?.course?.name ?? "",
  applications: s._count.applications,
});

router.get(
  "/students",
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<z.infer<typeof listQuery>>(req);
    const where = studentWhere(req, q);
    const [rows, total] = await Promise.all([
      prisma.student.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q), select: studentSelect }),
      prisma.student.count({ where }),
    ]);
    res.json(plain(paged(rows.map(shape), total, q)));
  })
);

router.get(
  "/students/export",
  asyncHandler(async (req, res) => {
    const rows = await prisma.student.findMany({ where: base(req), orderBy: { createdAt: "desc" }, take: 5000, select: studentSelect });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Students");
    ws.columns = [
      { header: "Registration ID", key: "registrationId", width: 20 }, { header: "Name", key: "fullName", width: 28 }, { header: "Mobile", key: "mobile", width: 14 },
      { header: "Course", key: "course", width: 24 }, { header: "Year", key: "year", width: 8 }, { header: "PRN", key: "prn", width: 16 },
      { header: "Status", key: "status", width: 14 }, { header: "Applications", key: "applications", width: 13 },
    ];
    rows.map(shape).forEach((r) => ws.addRow(r));
    ws.getRow(1).font = { bold: true };
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="college-students.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  })
);

router.get(
  "/students/:id",
  asyncHandler(async (req, res) => {
    const s = await prisma.student.findFirst({
      where: { id: req.params.id, ...base(req) },
      select: {
        ...studentSelect,
        applications: { orderBy: { appliedAt: "desc" }, select: { id: true, status: true, appliedAt: true, scholarship: { select: { name: true, provider: true } } } },
        certificates: { select: { certificateNo: true, issuedAt: true } },
      },
    });
    if (!s) throw notFound("Student not found");
    res.json(plain({ ...shape(s), applicationList: s.applications.map((a: any) => ({ id: a.id, status: a.status, appliedAt: a.appliedAt, scholarship: a.scholarship.name, provider: a.scholarship.provider })), certificates: s.certificates }));
  })
);

const appQuery = pageQuery.extend({ status: z.enum(["APPLIED", "UNDER_REVIEW", "APPROVED", "REJECTED", "AWARDED", "PAYMENT_RECEIVED"]).optional() });
router.get(
  "/applications",
  validate({ query: appQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<z.infer<typeof appQuery>>(req);
    const where: Prisma.ScholarshipApplicationWhereInput = { student: base(req), ...(q.status ? { status: q.status } : {}) };
    const [rows, total] = await Promise.all([
      prisma.scholarshipApplication.findMany({
        where, orderBy: { appliedAt: "desc" }, ...pageArgs(q),
        select: { id: true, status: true, appliedAt: true, scholarship: { select: { name: true, provider: true } }, student: { select: { id: true, registrationId: true, profile: { select: { fullName: true } } } } },
      }),
      prisma.scholarshipApplication.count({ where }),
    ]);
    res.json(plain(paged(rows.map((a) => ({ id: a.id, status: a.status, appliedAt: a.appliedAt, scholarship: a.scholarship.name, provider: a.scholarship.provider, studentId: a.student.id, registrationId: a.student.registrationId, studentName: a.student.profile?.fullName ?? "" })), total, q)));
  })
);

export default router;
