import { Router } from "express";
import ExcelJS from "exceljs";
import { z } from "zod";
import { prisma, Prisma } from "../lib/prisma";
import { asyncHandler, forbidden, notFound, validate, vq } from "../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../lib/pagination";
import { authenticate, enforcePasswordChange, requireRole } from "../middleware/auth";
import { audit } from "../lib/audit";
import { currentFy, fyLabel, fyRange } from "../services/ledger";
import { availableYears, collegeStats } from "../services/college-analytics";
import { createReceipt } from "../services/receipts";
import { brandedTablePdf, brandedXlsx, type Cell } from "../services/brand";

/**
 * College portal API. A college login sees ONLY the students of its own college. Isolation is enforced here,
 * server-side: the college id always comes from the session (User.collegeScope), never from the request.
 * Money visible here is limited to the college's own aggregate analytics and the scholarship receipts it entered
 * itself. A student's income, bank details and individual registration-payment proofs are never exposed.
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

// ─────────── Annual analytics (reporting year May → April) ───────────
const fyOnly = z.object({ fy: z.coerce.number().int().min(2000).max(2100).optional() });

router.get(
  "/analytics",
  validate({ query: fyOnly }),
  asyncHandler(async (req, res) => {
    const fy = vq<z.infer<typeof fyOnly>>(req).fy ?? currentFy();
    const [stats] = await collegeStats(fy, cid(req));
    const { start, end } = fyRange(fy);
    const monthly = await prisma.$queryRaw<any[]>`
      SELECT to_char(m, 'Mon YY') AS month,
        (SELECT count(*)::int FROM "Student" s JOIN "StudentProfile" sp ON sp."studentId" = s.id WHERE sp."collegeId" = ${cid(req)} AND s.status = 'REGISTERED' AND date_trunc('month', s."registeredAt") = m) AS registrations,
        (SELECT COALESCE(sum(r.amount),0)::float8 FROM "ScholarshipReceipt" r WHERE r."collegeId" = ${cid(req)} AND r.status::text = 'VERIFIED' AND date_trunc('month', r."paymentDate") = m) AS received
      FROM generate_series(make_timestamp(${fy}::int, 5, 1, 0, 0, 0), make_timestamp(${fy}::int + 1, 4, 1, 0, 0, 0), interval '1 month') m ORDER BY m`;
    res.json(plain({ fy, label: fyLabel(fy), years: await availableYears(cid(req)), stats, monthly }));
  })
);

// ─────────── College-wise student records (search / sort / filter) ───────────
const recQuery = pageQuery.extend({
  q: z.string().trim().max(100).optional(),
  payment: z.enum(["SUCCESS", "PENDING_VERIFICATION", "REJECTED", "NONE"]).optional(),
  application: z.string().max(30).optional(),
  sort: z.enum(["name", "registeredAt", "createdAt"]).default("createdAt"),
  dir: z.enum(["asc", "desc"]).default("desc"),
});

async function recordRows(req: any, q: z.infer<typeof recQuery>, paging: boolean) {
  const and: Prisma.StudentWhereInput[] = [base(req)];
  if (q.q) and.push({ OR: [{ registrationId: { contains: q.q, mode: "insensitive" } }, { profile: { is: { OR: [{ fullName: { contains: q.q, mode: "insensitive" } }, { mobile: { contains: q.q } }] } } }] });
  if (q.payment === "NONE") and.push({ payments: { none: { purpose: "REGISTRATION_FEE" } } });
  else if (q.payment) and.push({ payments: { some: { purpose: "REGISTRATION_FEE", status: q.payment as any } } });
  if (q.application) and.push(q.application === "NOT_STARTED" ? { finalApplication: { is: null } } : { finalApplication: { is: { status: q.application as any } } });
  const where = { AND: and };
  const orderBy: Prisma.StudentOrderByWithRelationInput = q.sort === "name" ? { profile: { fullName: q.dir } } : { [q.sort]: q.dir };
  const [rows, total] = await Promise.all([
    prisma.student.findMany({
      where, orderBy, ...(paging ? pageArgs(q) : { skip: 0, take: 5000 }),
      select: {
        id: true, registrationId: true, status: true, registeredAt: true, createdAt: true,
        profile: { select: { fullName: true, mobile: true, universityName: true, stream: true, currentYear: true, college: { select: { name: true } }, course: { select: { name: true } } } },
        payments: { where: { purpose: "REGISTRATION_FEE" }, orderBy: { createdAt: "desc" }, take: 1, select: { status: true } },
        finalApplication: { select: { status: true, applicationRef: true, submittedAt: true } },
      },
    }),
    prisma.student.count({ where }),
  ]);
  const ids = rows.map((r) => r.id);
  const receipts = await prisma.scholarshipReceipt.findMany({ where: { collegeId: cid(req), studentId: { in: ids }, status: "VERIFIED" }, orderBy: { paymentDate: "desc" }, select: { studentId: true, amount: true, paymentDate: true, txnRef: true, category: true } });
  const byStu = new Map<string, typeof receipts>();
  for (const r of receipts) byStu.set(r.studentId!, [...(byStu.get(r.studentId!) ?? []), r]);
  return {
    total,
    rows: rows.map((s) => {
      const rc = byStu.get(s.id) ?? [];
      return {
        id: s.id, fullName: s.profile?.fullName ?? "", registrationId: s.registrationId, mobile: s.profile?.mobile ?? "", college: s.profile?.college?.name ?? "", university: s.profile?.universityName ?? "",
        department: s.profile?.stream ?? "", course: s.profile?.course?.name ?? "", academicYear: s.profile?.currentYear ?? null, scholarshipCategory: rc[0]?.category ?? "",
        registeredAt: s.registeredAt, paymentStatus: s.payments[0]?.status ?? "NONE", applicationStatus: s.finalApplication?.status ?? (s.status === "REGISTERED" ? "NOT_STARTED" : "—"),
        scholarshipAmount: rc.reduce((a, r) => a + Number(r.amount), 0), scholarshipPaymentDate: rc[0]?.paymentDate ?? null, transactionRef: rc.map((r) => r.txnRef).join(", "),
      };
    }),
  };
}

router.get(
  "/records",
  validate({ query: recQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<z.infer<typeof recQuery>>(req);
    const { rows, total } = await recordRows(req, q, true);
    res.json(plain(paged(rows, total, q)));
  })
);

// ─────────── RECEIVED SCHOLARSHIP PAYMENTS ───────────
router.get(
  "/receipts",
  validate({ query: pageQuery.extend({ status: z.enum(["PENDING", "VERIFIED", "REJECTED"]).optional(), q: z.string().trim().max(80).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where: Prisma.ScholarshipReceiptWhereInput = { collegeId: cid(req), ...(q.status ? { status: q.status } : {}), ...(q.q ? { OR: [{ studentName: { contains: q.q, mode: "insensitive" } }, { txnRef: { contains: q.q, mode: "insensitive" } }, { studentMobile: { contains: q.q } }] } : {}) };
    const [items, total, agg] = await Promise.all([
      prisma.scholarshipReceipt.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q) }),
      prisma.scholarshipReceipt.count({ where }),
      prisma.scholarshipReceipt.groupBy({ by: ["status"], where: { collegeId: cid(req) }, _sum: { amount: true }, _count: { _all: true } }),
    ]);
    const c = await prisma.college.findUnique({ where: { id: cid(req) }, select: { name: true } });
    res.json(plain({ ...paged(items.map((i) => ({ ...i, collegeName: c?.name, matched: !!i.studentId, createdById: undefined, verifiedById: undefined })), total, q), totals: Object.fromEntries(agg.map((a) => [a.status, { count: a._count._all, amount: Number(a._sum.amount ?? 0) }])) }));
  })
);

router.post(
  "/receipts",
  validate({
    body: z.object({
      studentName: z.string().trim().min(2).max(120),
      studentMobile: z.string().trim().regex(/^\d{10}$/, "Enter exactly 10 digits"),
      category: z.string().trim().max(60).optional(),
      amount: z.coerce.number().positive().max(10_000_000),
      paymentDate: z.coerce.date(),
      txnRef: z.string().trim().min(4).max(60).regex(/^[A-Za-z0-9\-_/]+$/, "Letters, digits, - _ / only"),
    }),
  }),
  asyncHandler(async (req, res) => {
    const r = await createReceipt(cid(req), req.user!.id, req.body);
    await audit(req, { action: "receipt.create", entity: "ScholarshipReceipt", entityId: r.id, details: { txnRef: r.txnRef, amount: Number(r.amount), matched: !!r.studentId } });
    res.status(201).json(plain({ id: r.id, status: r.status, matched: !!r.studentId, txnRef: r.txnRef }));
  })
);

// ─────────── Branded reports (PDF / Excel) ───────────
const repQuery = fyOnly.extend({ kind: z.enum(["summary", "yearwise", "students", "recipients", "nonrecipients", "applications", "incomplete", "unmatched"]).default("summary"), format: z.enum(["pdf", "xlsx"]).default("pdf") });
const inr = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

router.get(
  "/reports",
  validate({ query: repQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<z.infer<typeof repQuery>>(req);
    const fy = q.fy ?? currentFy();
    const college = await prisma.college.findUniqueOrThrow({ where: { id: cid(req) }, select: { name: true, university: true } });
    const sub = `${college.name}  |  Reporting year ${fyLabel(fy)} (May–April)`;
    let spec: { title: string; subtitle: string; columns: string[]; rows: Cell[][]; widths?: number[] };
    const d = (x: any) => (x ? new Date(x).toLocaleDateString("en-IN") : "");
    const regRows = async (extra: Prisma.StudentWhereInput) => {
      const { start, end } = fyRange(fy);
      return prisma.student.findMany({ where: { AND: [base(req), { status: "REGISTERED", registeredAt: { lt: end } }, extra] }, orderBy: { registeredAt: "asc" }, take: 5000, select: { id: true, registrationId: true, registeredAt: true, profile: { select: { fullName: true, mobile: true, course: { select: { name: true } } } }, finalApplication: { select: { status: true } } } });
    };
    if (q.kind === "summary") {
      const [s] = await collegeStats(fy, cid(req));
      spec = { title: "College Annual Summary Report", subtitle: sub, columns: ["Measure", "Value"], widths: [3, 1.5], rows: [
        ["Total registrations (this year)", s.registeredStudents], ["Verified registrations", s.verifiedRegistrations], ["Pending registrations (payment awaiting verification)", s.pendingRegistrations],
        ["Annual growth vs previous year", s.growthPercent == null ? "n/a" : `${s.growthPercent}%`], ["Registration fee collection (INR)", inr(s.registrationFees)],
        ["Scholarship recipients", s.recipients], ["Students not receiving scholarships", s.nonRecipients], ["Pending applications", s.pendingApplications], ["Waiting applications", s.waitingApplications], ["Rejected applications", s.rejectedApplications],
        ["Registered students without a completed application", s.notCompleted], ["Scholarship receipts without a matching registration record", s.unmatchedReceipts],
        ["Total scholarship amount received (verified, INR)", inr(s.amountReceived)], ["Total scholarship amount distributed (approved, INR)", inr(s.amountDistributed)], ["Outstanding scholarship amount (INR)", inr(s.outstanding)],
        ["Receipts awaiting Admin verification", `${s.pendingReceiptCount} (INR ${inr(s.pendingReceiptAmount)})`],
      ] };
    } else if (q.kind === "yearwise") {
      const years = (await availableYears(cid(req))).slice(0, 6);
      const all = await Promise.all(years.map((y) => collegeStats(y.fy, cid(req)).then((r) => r[0])));
      spec = { title: "Year-wise Statistics", subtitle: college.name, columns: ["Year", "Registered", "Growth %", "Fees (INR)", "Recipients", "Received (INR)", "Distributed (INR)", "Outstanding (INR)"], rows: all.map((s) => [s.fyLabel, s.registeredStudents, s.growthPercent ?? "n/a", inr(s.registrationFees), s.recipients, inr(s.amountReceived), inr(s.amountDistributed), inr(s.outstanding)]) };
    } else if (q.kind === "students") {
      const { rows } = await recordRows(req, { page: 1, pageSize: 100, sort: "name", dir: "asc" } as any, false);
      spec = { title: "Student Records", subtitle: sub, columns: ["Name", "Reg. ID", "Mobile", "Course", "Year", "Registered", "Payment", "Application", "Scholarship (INR)", "Paid on", "Txn ref"], widths: [2, 1.5, 1.1, 1.6, .5, 1, 1.2, 1.4, 1, 1, 1.6],
        rows: rows.map((r) => [r.fullName, r.registrationId ?? "", r.mobile, r.course, r.academicYear ?? "", d(r.registeredAt), r.paymentStatus, r.applicationStatus, r.scholarshipAmount ? inr(r.scholarshipAmount) : "", d(r.scholarshipPaymentDate), r.transactionRef]) };
    } else if (q.kind === "recipients" || q.kind === "nonrecipients") {
      const rcpt = await prisma.scholarshipReceipt.findMany({ where: { collegeId: cid(req), status: "VERIFIED", studentId: { not: null } }, select: { studentId: true } });
      const set = rcpt.map((r) => r.studentId!);
      if (q.kind === "recipients") {
        const rows = await prisma.scholarshipReceipt.findMany({ where: { collegeId: cid(req), status: "VERIFIED", studentId: { not: null } }, orderBy: { paymentDate: "desc" }, take: 5000 });
        spec = { title: "Scholarship Recipients", subtitle: sub, columns: ["Student", "Mobile", "Category", "Amount (INR)", "Payment date", "Transaction ref"], rows: rows.map((r) => [r.studentName, r.studentMobile, r.category ?? "", inr(Number(r.amount)), d(r.paymentDate), r.txnRef]) };
      } else {
        const rows = await regRows({ id: { notIn: set } });
        spec = { title: "Students Not Receiving Scholarships", subtitle: sub, columns: ["Student", "Registration ID", "Mobile", "Course", "Registered", "Application"], rows: rows.map((r) => [r.profile?.fullName ?? "", r.registrationId ?? "", r.profile?.mobile ?? "", r.profile?.course?.name ?? "", d(r.registeredAt), r.finalApplication?.status ?? "NOT_STARTED"]) };
      }
    } else if (q.kind === "applications") {
      const rows = await regRows({ finalApplication: { is: { status: { in: ["SUBMITTED", "UNDER_REVIEW", "CORRECTION_REQUIRED", "DOCUMENTS_VERIFIED", "REJECTED"] } } } });
      spec = { title: "Pending, Waiting and Rejected Applications", subtitle: sub, columns: ["Student", "Registration ID", "Mobile", "Course", "Application status"], rows: rows.map((r) => [r.profile?.fullName ?? "", r.registrationId ?? "", r.profile?.mobile ?? "", r.profile?.course?.name ?? "", r.finalApplication?.status ?? ""]) };
    } else if (q.kind === "incomplete") {
      const rows = await regRows({ OR: [{ finalApplication: { is: null } }, { finalApplication: { is: { submittedAt: null } } }] });
      spec = { title: "Registered Students Without a Completed Application", subtitle: sub, columns: ["Student", "Registration ID", "Mobile", "Course", "Registered on"], rows: rows.map((r) => [r.profile?.fullName ?? "", r.registrationId ?? "", r.profile?.mobile ?? "", r.profile?.course?.name ?? "", d(r.registeredAt)]) };
    } else {
      const rows = await prisma.scholarshipReceipt.findMany({ where: { collegeId: cid(req), studentId: null, status: { not: "REJECTED" } }, orderBy: { paymentDate: "desc" }, take: 5000 });
      spec = { title: "Scholarship Receipts Without a Matching Registration Record", subtitle: sub, columns: ["Student", "Mobile", "Category", "Amount (INR)", "Payment date", "Transaction ref", "Status"], rows: rows.map((r) => [r.studentName, r.studentMobile, r.category ?? "", inr(Number(r.amount)), d(r.paymentDate), r.txnRef, r.status]) };
    }
    await audit(req, { action: "college.report", entity: "Report", details: { kind: q.kind, fy, format: q.format } });
    const name = `${q.kind}-report-${fyLabel(fy)}.${q.format}`;
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    if (q.format === "xlsx") { res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); res.send(await brandedXlsx(spec)); }
    else { res.setHeader("Content-Type", "application/pdf"); res.send(await brandedTablePdf(spec, { landscape: spec.columns.length > 5 })); }
  })
);

export default router;
