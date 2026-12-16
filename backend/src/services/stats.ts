
import { prisma, Prisma } from "../lib/prisma";
import { studentScope, type AuthUser } from "../middleware/auth";

const num = (v: unknown) =>
  v === null || v === undefined ? 0 : Number(v);

function scopeIds(u: AuthUser): number[] {
  return u.role === "SUPER_ADMIN" ? [] : u.collegeScope;
}

const collegeFilter = (ids: number[], alias = "sp") =>
  ids.length
    ? Prisma.sql`AND ${Prisma.raw(`${alias}."collegeId"`)} IN (${Prisma.join(ids)})`
    : Prisma.empty;

const studentFilter = (ids: number[], studentAlias = "s", profileAlias = "sp") =>
  ids.length
    ? Prisma.sql`AND ${Prisma.raw(`${profileAlias}."collegeId"`)} IN (${Prisma.join(ids)})`
    : Prisma.empty;

/** Public landing-page statistics */
export async function publicStats() {
  const [
    registered,
    colleges,
    scholarships,
    awarded,
    amount,
    demo,
  ] = await Promise.all([
    prisma.student.count({
      where: { status: "REGISTERED", deletedAt: null },
    }),

    prisma.studentProfile.findMany({
      where: {
        collegeId: { not: null },
        student: { status: "REGISTERED", deletedAt: null },
      },
      distinct: ["collegeId"],
      select: { collegeId: true },
    }),

    prisma.scholarship.count({
      where: { deletedAt: null },
    }),

    prisma.scholarshipApplication.findMany({
      where: {
        award: { verificationStatus: "APPROVED" },
      },
      distinct: ["studentId"],
      select: { studentId: true },
    }),

    prisma.scholarshipAward.aggregate({
      where: { verificationStatus: "APPROVED" },
      _sum: { amount: true },
    }),

    prisma.student.count({
      where: {
        isDemo: true,
        status: "REGISTERED",
        deletedAt: null,
      },
    }),
  ]);

  return {
    registeredStudents: registered,
    collegesCovered: colleges.length,
    scholarshipOpportunities: scholarships,
    studentsAwarded: awarded.length,
    totalAmountAwarded: num(amount._sum.amount),
    includesDemoData: demo > 0,
  };
}

/** Admin dashboard overview */
export async function adminOverview(u: AuthUser) {
  const sw = {
    deletedAt: null,
    ...studentScope(u),
  } as const;

  const [
    totalStudents,
    activeStudents,
    newRegs,
    pendingPayments,
    successPayments,
    failedPayments,
    revenue,
    totalScholarships,
    awardedStudents,
    waiting,
    awardSum,
    pendingDocs,
    openTickets,
    pendingVerifications,
  ] = await Promise.all([
    prisma.student.count({ where: sw }),

    prisma.student.count({
      where: { ...sw, user: { isActive: true } },
    }),

    prisma.student.count({
      where: {
        ...sw,
        createdAt: {
          gte: new Date(Date.now() - 30 * 864e5),
        },
      },
    }),

    prisma.payment.count({
      where: {
        status: { in: ["CREATED", "PENDING"] },
        student: sw,
      },
    }),

    prisma.payment.count({
      where: { status: "SUCCESS", student: sw },
    }),

    prisma.payment.count({
      where: { status: "FAILED", student: sw },
    }),

    prisma.payment.aggregate({
      where: { status: "SUCCESS", student: sw },
      _sum: { amount: true },
    }),

    prisma.scholarship.count({
      where: { deletedAt: null },
    }),

    prisma.scholarshipApplication.findMany({
      where: {
        award: { verificationStatus: "APPROVED" },
        student: sw,
      },
      distinct: ["studentId"],
      select: { studentId: true },
    }),

    prisma.scholarshipApplication.findMany({
      where: {
        status: { in: ["APPLIED", "UNDER_REVIEW"] },
        student: sw,
      },
      distinct: ["studentId"],
      select: { studentId: true },
    }),

    prisma.scholarshipAward.aggregate({
      where: {
        verificationStatus: "APPROVED",
        application: { student: sw },
      },
      _sum: { amount: true },
    }),

    prisma.uploadedDocument.count({
      where: {
        verificationStatus: "PENDING",
        deletedAt: null,
        student: sw,
      },
    }),

    prisma.supportTicket.count({
      where: {
        status: { in: ["OPEN", "IN_PROGRESS"] },
        student: sw,
      },
    }),

    prisma.scholarshipVerification.count({
      where: {
        status: { in: ["REPORTED", "ADMIN_VERIFIED"] },
        application: { student: sw },
      },
    }),
  ]);

  const ids = scopeIds(u);

  // Pre-aggregate payments and awards separately.
  // This prevents duplicate sums caused by multiple JOIN relationships.
  const collegeWise = await prisma.$queryRaw<any[]>`
    WITH college_students AS (
      SELECT
        c.id AS college_id,
        c.name AS college_name,
        s.id AS student_id,
        s.status AS student_status
      FROM "College" c
      JOIN "StudentProfile" sp
        ON sp."collegeId" = c.id
      JOIN "Student" s
        ON s.id = sp."studentId"
       AND s."deletedAt" IS NULL
      WHERE c."deletedAt" IS NULL
      ${ids.length ? Prisma.sql`AND c.id IN (${Prisma.join(ids)})` : Prisma.empty}
    ),
    student_counts AS (
      SELECT
        college_id,
        college_name,
        COUNT(DISTINCT student_id)::int AS students,
        COUNT(DISTINCT student_id)
          FILTER (WHERE student_status = 'REGISTERED')::int AS registered
      FROM college_students
      GROUP BY college_id, college_name
    ),
    payment_totals AS (
      SELECT
        cs.college_id,
        COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'SUCCESS'), 0)::float8 AS revenue
      FROM college_students cs
      LEFT JOIN "Payment" p
        ON p."studentId" = cs.student_id
      GROUP BY cs.college_id
    ),
    award_totals AS (
      SELECT
        cs.college_id,
        COUNT(DISTINCT a."studentId")
          FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded,
        COALESCE(
          SUM(aw.amount) FILTER (WHERE aw."verificationStatus" = 'APPROVED'),
          0
        )::float8 AS "awardAmount"
      FROM college_students cs
      LEFT JOIN "ScholarshipApplication" a
        ON a."studentId" = cs.student_id
      LEFT JOIN "ScholarshipAward" aw
        ON aw."applicationId" = a.id
      GROUP BY cs.college_id
    )
    SELECT
      sc.college_id AS id,
      sc.college_name AS name,
      sc.students,
      sc.registered,
      COALESCE(pt.revenue, 0)::float8 AS revenue,
      COALESCE(at.awarded, 0)::int AS awarded,
      COALESCE(at."awardAmount", 0)::float8 AS "awardAmount"
    FROM student_counts sc
    LEFT JOIN payment_totals pt
      ON pt.college_id = sc.college_id
    LEFT JOIN award_totals at
      ON at.college_id = sc.college_id
    ORDER BY sc.students DESC
    LIMIT 25
  `;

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
    const x = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)
    );

    out.push(
      `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}`
    );
  }

  return out;
}

const fillMonths = (
  rows: Array<{ m: string; v: number }>,
  n = 12
) => {
  const map = new Map(rows.map((r) => [r.m, num(r.v)]));

  return lastMonths(n).map((m) => ({
    month: m,
    value: map.get(m) ?? 0,
  }));
};

/** Admin analytics */
export async function analytics(u: AuthUser) {
  const ids = scopeIds(u);
  const f = collegeFilter(ids);

  const [
    regs,
    rev,
    byCategory,
    collegeWise,
    scholarshipWise,
    payStats,
    yearWise,
  ] = await Promise.all([
    // Monthly registrations
    prisma.$queryRaw<any[]>`
      SELECT
        to_char(date_trunc('month', s."createdAt"), 'YYYY-MM') AS m,
        COUNT(DISTINCT s.id)::int AS v
      FROM "Student" s
      LEFT JOIN "StudentProfile" sp
        ON sp."studentId" = s.id
      WHERE s."deletedAt" IS NULL
        AND s."createdAt" >= date_trunc('month', now()) - interval '11 months'
        ${f}
      GROUP BY 1
      ORDER BY 1
    `,

    // Monthly revenue
    prisma.$queryRaw<any[]>`
      SELECT
        to_char(date_trunc('month', p."paidAt"), 'YYYY-MM') AS m,
        COALESCE(SUM(p.amount), 0)::float8 AS v
      FROM "Payment" p
      JOIN "Student" s
        ON s.id = p."studentId"
       AND s."deletedAt" IS NULL
      JOIN "StudentProfile" sp
        ON sp."studentId" = s.id
      WHERE p.status = 'SUCCESS'
        AND p."paidAt" >= date_trunc('month', now()) - interval '11 months'
        ${f}
      GROUP BY 1
      ORDER BY 1
    `,

    // Scholarship category analytics with college scope
    prisma.$queryRaw<any[]>`
      WITH scoped_applications AS (
        SELECT a.id, a."scholarshipId"
        FROM "ScholarshipApplication" a
        JOIN "Student" s
          ON s.id = a."studentId"
         AND s."deletedAt" IS NULL
        LEFT JOIN "StudentProfile" sp
          ON sp."studentId" = s.id
        WHERE 1 = 1
        ${studentFilter(ids)}
      )
      SELECT
        sch.category::text AS category,
        COUNT(DISTINCT sch.id)::int AS scholarships,
        COUNT(DISTINCT a.id)::int AS applications,
        COUNT(DISTINCT a.id)
          FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded,
        COALESCE(
          SUM(aw.amount) FILTER (WHERE aw."verificationStatus" = 'APPROVED'),
          0
        )::float8 AS amount
      FROM "Scholarship" sch
      LEFT JOIN scoped_applications a
        ON a."scholarshipId" = sch.id
      LEFT JOIN "ScholarshipAward" aw
        ON aw."applicationId" = a.id
      WHERE sch."deletedAt" IS NULL
      GROUP BY sch.category
      ORDER BY applications DESC
    `,

    // College-wise registrations
    prisma.$queryRaw<any[]>`
      SELECT
        c.name,
        COUNT(DISTINCT s.id)::int AS students
      FROM "College" c
      JOIN "StudentProfile" sp
        ON sp."collegeId" = c.id
      JOIN "Student" s
        ON s.id = sp."studentId"
       AND s."deletedAt" IS NULL
      WHERE c."deletedAt" IS NULL
        ${ids.length ? Prisma.sql`AND c.id IN (${Prisma.join(ids)})` : Prisma.empty}
      GROUP BY c.id, c.name
      ORDER BY students DESC
      LIMIT 10
    `,

    // Scholarship-wise success
    prisma.$queryRaw<any[]>`
      WITH scoped_applications AS (
        SELECT a.id, a."scholarshipId"
        FROM "ScholarshipApplication" a
        JOIN "Student" s
          ON s.id = a."studentId"
         AND s."deletedAt" IS NULL
        LEFT JOIN "StudentProfile" sp
          ON sp."studentId" = s.id
        WHERE 1 = 1
        ${studentFilter(ids)}
      )
      SELECT
        sch.name,
        COUNT(a.id)::int AS applications,
        COUNT(a.id)
          FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded
      FROM "Scholarship" sch
      LEFT JOIN scoped_applications a
        ON a."scholarshipId" = sch.id
      LEFT JOIN "ScholarshipAward" aw
        ON aw."applicationId" = a.id
      WHERE sch."deletedAt" IS NULL
      GROUP BY sch.id, sch.name
      HAVING COUNT(a.id) > 0
      ORDER BY awarded DESC, applications DESC
      LIMIT 10
    `,

    // Payment statistics with college scope
    prisma.$queryRaw<any[]>`
      SELECT
        p.status,
        COUNT(*)::int AS count,
        COALESCE(SUM(p.amount), 0)::float8 AS amount
      FROM "Payment" p
      JOIN "Student" s
        ON s.id = p."studentId"
       AND s."deletedAt" IS NULL
      LEFT JOIN "StudentProfile" sp
        ON sp."studentId" = s.id
      WHERE 1 = 1
        ${studentFilter(ids)}
      GROUP BY p.status
      ORDER BY p.status
    `,

    // Year-wise totals. Payments are aggregated before joining students.
    prisma.$queryRaw<any[]>`
      WITH scoped_students AS (
        SELECT s.id, s."academicYearId"
        FROM "Student" s
        LEFT JOIN "StudentProfile" sp
          ON sp."studentId" = s.id
        WHERE s."deletedAt" IS NULL
          ${studentFilter(ids)}
      ),
      year_students AS (
        SELECT
          "academicYearId",
          COUNT(DISTINCT id)::int AS students
        FROM scoped_students
        GROUP BY "academicYearId"
      ),
      year_revenue AS (
        SELECT
          ss."academicYearId",
          COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'SUCCESS'), 0)::float8 AS revenue
        FROM scoped_students ss
        JOIN "Payment" p
          ON p."studentId" = ss.id
        GROUP BY ss."academicYearId"
      )
      SELECT
        ay.label,
        COALESCE(ys.students, 0)::int AS students,
        COALESCE(yr.revenue, 0)::float8 AS revenue
      FROM "AcademicYear" ay
      LEFT JOIN year_students ys
        ON ys."academicYearId" = ay.id
      LEFT JOIN year_revenue yr
        ON yr."academicYearId" = ay.id
      ORDER BY ay."startDate"
    `,
  ]);

  return {
    monthlyRegistrations: fillMonths(regs),
    monthlyRevenue: fillMonths(rev),
    scholarshipDistribution: byCategory,
    collegeWiseRegistrations: collegeWise,
    scholarshipWiseSuccess: scholarshipWise,

    paymentStats: payStats.map((p) => ({
      status: p.status,
      count: num(p.count),
      amount: num(p.amount),
    })),

    yearWise,
  };
}
