import { memo } from "../lib/memo";
import { prisma, Prisma } from "../lib/prisma";
import { studentScope, type AuthUser } from "../middleware/auth";

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/** Public landing-page numbers. Counted live from the database — nothing is hard-coded.
 *  `includesDemoData` lets the UI label the numbers while the system still holds seeded demo records. */
export async function publicStats() {
  const [registered, colleges, scholarships, awarded, stories, demo] = await Promise.all([
    prisma.student.count({ where: { status: "REGISTERED", deletedAt: null } }),
    prisma.studentProfile.findMany({ where: { collegeId: { not: null }, student: { status: "REGISTERED", deletedAt: null } }, distinct: ["collegeId"], select: { collegeId: true } }),
    prisma.scholarship.count({ where: { deletedAt: null } }),
    prisma.scholarshipApplication.findMany({ where: { award: { verificationStatus: "APPROVED" } }, distinct: ["studentId"], select: { studentId: true } }),
    prisma.successStory.count({ where: { isPublished: true } }),
    prisma.student.count({ where: { isDemo: true, status: "REGISTERED", deletedAt: null } }),
  ]);
  return {
    registeredStudents: registered,
    collegesCovered: colleges.length,
    scholarshipOpportunities: scholarships,
    studentsAwarded: awarded.length,
    successStories: stories, // money figures are admin-only, never public
    includesDemoData: demo > 0,
  };
}

function scopeIds(u: AuthUser): number[] {
  return u.role === "SUPER_ADMIN" ? [] : u.collegeScope;
}
const collegeFilter = (ids: number[], alias = "sp") => (ids.length ? Prisma.sql`AND ${Prisma.raw(`${alias}."collegeId"`)} IN (${Prisma.join(ids)})` : Prisma.empty);

export function adminOverview(u: AuthUser) {
  return memo(`overview:${u.id}`, 20000, () => adminOverviewLoad(u));
}
async function adminOverviewLoad(u: AuthUser) {
  const sw = { deletedAt: null, ...studentScope(u) } as const;
  const [totalStudents, activeStudents, newRegs, pendingPayments, successPayments, failedPayments, revenue, totalScholarships, awardedStudents, waiting, awardSum, pendingDocs, openTickets, pendingVerifications] =
    await Promise.all([
      prisma.student.count({ where: sw }),
      prisma.student.count({ where: { ...sw, user: { isActive: true } } }),
      prisma.student.count({ where: { ...sw, createdAt: { gte: new Date(Date.now() - 30 * 864e5) } } }),
      prisma.payment.count({ where: { status: { in: ["CREATED", "PENDING"] }, student: sw } }),
      prisma.payment.count({ where: { status: "SUCCESS", student: sw } }),
      prisma.payment.count({ where: { status: "FAILED", student: sw } }),
      prisma.payment.aggregate({ where: { status: "SUCCESS", student: sw }, _sum: { amount: true } }),
      prisma.scholarship.count({ where: { deletedAt: null } }),
      prisma.scholarshipApplication.findMany({ where: { award: { verificationStatus: "APPROVED" }, student: sw }, distinct: ["studentId"], select: { studentId: true } }),
      prisma.scholarshipApplication.findMany({ where: { status: { in: ["APPLIED", "UNDER_REVIEW"] }, student: sw }, distinct: ["studentId"], select: { studentId: true } }),
      prisma.scholarshipAward.aggregate({ where: { verificationStatus: "APPROVED", application: { student: sw } }, _sum: { amount: true } }),
      prisma.uploadedDocument.count({ where: { verificationStatus: "PENDING", deletedAt: null, student: sw } }),
      prisma.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] }, student: sw } }),
      prisma.scholarshipVerification.count({ where: { status: { in: ["REPORTED", "ADMIN_VERIFIED"] }, application: { student: sw } } }),
    ]);
  const ids = scopeIds(u);
  const collegeWise = await prisma.$queryRaw<any[]>`
    SELECT c.id, c.name,
      count(DISTINCT s.id)::int AS students,
      count(DISTINCT s.id) FILTER (WHERE s.status = 'REGISTERED')::int AS registered,
      coalesce(sum(p.amount) FILTER (WHERE p.status = 'SUCCESS'), 0)::float8 AS revenue,
      count(DISTINCT a."studentId") FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded,
      coalesce(sum(aw.amount) FILTER (WHERE aw."verificationStatus" = 'APPROVED'), 0)::float8 AS "awardAmount"
    FROM "College" c
    LEFT JOIN "StudentProfile" sp ON sp."collegeId" = c.id
    LEFT JOIN "Student" s ON s.id = sp."studentId" AND s."deletedAt" IS NULL
    LEFT JOIN "Payment" p ON p."studentId" = s.id
    LEFT JOIN "ScholarshipApplication" a ON a."studentId" = s.id
    LEFT JOIN "ScholarshipAward" aw ON aw."applicationId" = a.id
    WHERE c."deletedAt" IS NULL ${ids.length ? Prisma.sql`AND c.id IN (${Prisma.join(ids)})` : Prisma.empty}
    GROUP BY c.id, c.name
    HAVING count(DISTINCT s.id) > 0
    ORDER BY students DESC
    LIMIT 25`;
  return {
    totalStudents,
    activeStudents,
    newRegistrations: newRegs,
    pendingPayments,
    successfulPayments: successPayments,
    failedPayments,
    totalRevenue: num(revenue._sum.amount),
    totalScholarships,
    studentsReceivedScholarship: awardedStudents.length,
    studentsWaitingForResults: waiting.length,
    totalScholarshipAmount: num(awardSum._sum.amount),
    pendingDocuments: pendingDocs,
    openTickets,
    pendingVerifications,
    collegeWise,
  };
}

function lastMonths(n: number): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setUTCDate(1);
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(`${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}
const fillMonths = (rows: Array<{ m: string; v: number }>, n = 12) => {
  const map = new Map(rows.map((r) => [r.m, r.v]));
  return lastMonths(n).map((m) => ({ month: m, value: map.get(m) ?? 0 }));
};

export async function analytics(u: AuthUser) {
  const ids = scopeIds(u);
  const f = collegeFilter(ids);
  const [regs, rev, byCategory, collegeWise, scholarshipWise, payStats, yearWise] = await Promise.all([
    prisma.$queryRaw<any[]>`
      SELECT to_char(date_trunc('month', s."createdAt"), 'YYYY-MM') AS m, count(*)::int AS v
      FROM "Student" s LEFT JOIN "StudentProfile" sp ON sp."studentId" = s.id
      WHERE s."deletedAt" IS NULL AND s."createdAt" >= date_trunc('month', now()) - interval '11 months' ${f}
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<any[]>`
      SELECT to_char(date_trunc('month', p."paidAt"), 'YYYY-MM') AS m, sum(p.amount)::float8 AS v
      FROM "Payment" p JOIN "StudentProfile" sp ON sp."studentId" = p."studentId"
      WHERE p.status = 'SUCCESS' AND p."paidAt" >= date_trunc('month', now()) - interval '11 months' ${f}
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<any[]>`
      SELECT sch.category::text AS category,
        count(DISTINCT sch.id)::int AS scholarships,
        count(DISTINCT a.id)::int AS applications,
        count(DISTINCT a.id) FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded,
        coalesce(sum(aw.amount) FILTER (WHERE aw."verificationStatus" = 'APPROVED'), 0)::float8 AS amount
      FROM "Scholarship" sch
      LEFT JOIN "ScholarshipApplication" a ON a."scholarshipId" = sch.id
      LEFT JOIN "ScholarshipAward" aw ON aw."applicationId" = a.id
      WHERE sch."deletedAt" IS NULL
      GROUP BY sch.category ORDER BY applications DESC`,
    prisma.$queryRaw<any[]>`
      SELECT c.name, count(DISTINCT s.id)::int AS students
      FROM "College" c JOIN "StudentProfile" sp ON sp."collegeId" = c.id
      JOIN "Student" s ON s.id = sp."studentId" AND s."deletedAt" IS NULL
      WHERE c."deletedAt" IS NULL ${ids.length ? Prisma.sql`AND c.id IN (${Prisma.join(ids)})` : Prisma.empty}
      GROUP BY c.name ORDER BY students DESC LIMIT 10`,
    prisma.$queryRaw<any[]>`
      SELECT sch.name,
        count(a.id)::int AS applications,
        count(a.id) FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded
      FROM "Scholarship" sch
      LEFT JOIN "ScholarshipApplication" a ON a."scholarshipId" = sch.id
      LEFT JOIN "ScholarshipAward" aw ON aw."applicationId" = a.id
      WHERE sch."deletedAt" IS NULL
      GROUP BY sch.id, sch.name HAVING count(a.id) > 0
      ORDER BY awarded DESC, applications DESC LIMIT 10`,
    prisma.payment.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
    prisma.$queryRaw<any[]>`
      SELECT ay.label,
        count(DISTINCT s.id)::int AS students,
        coalesce(sum(p.amount) FILTER (WHERE p.status = 'SUCCESS'), 0)::float8 AS revenue
      FROM "AcademicYear" ay
      LEFT JOIN "Student" s ON s."academicYearId" = ay.id AND s."deletedAt" IS NULL
      LEFT JOIN "Payment" p ON p."studentId" = s.id
      GROUP BY ay.label, ay."startDate" ORDER BY ay."startDate"`,
  ]);
  return {
    monthlyRegistrations: fillMonths(regs),
    monthlyRevenue: fillMonths(rev),
    scholarshipDistribution: byCategory,
    collegeWiseRegistrations: collegeWise,
    scholarshipWiseSuccess: scholarshipWise,
    paymentStats: payStats.map((p) => ({ status: p.status, count: p._count._all, amount: num(p._sum.amount) })),
    yearWise,
  };
}
