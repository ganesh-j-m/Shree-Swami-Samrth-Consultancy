import { prisma, Prisma } from "../lib/prisma";
import { fyLabel, fyRange, currentFy } from "./ledger";

export interface CollegeStats {
  collegeId: number; collegeName: string; university: string | null; fy: number; fyLabel: string;
  totalStudents: number; registeredStudents: number; verifiedRegistrations: number; pendingRegistrations: number; previousYearRegistered: number; growthPercent: number | null;
  registrationFees: number; feeTransactions: number;
  recipients: number; nonRecipients: number; unmatchedReceipts: number;
  rejectedApplications: number; pendingApplications: number; waitingApplications: number; notCompleted: number;
  amountReceived: number; amountDistributed: number; outstanding: number; pendingReceiptCount: number; pendingReceiptAmount: number; receiptTransactions: number;
}

const num = (v: unknown) => Number(v ?? 0);

/**
 * Per-college analytics for one reporting year (May → April), computed server-side from the database.
 *  Received    = Admin-VERIFIED scholarship receipts entered by the college (payment date in the year).
 *  Distributed = scholarship awards the Admin APPROVED (award date in the year) for the college's students.
 *  Outstanding = max(distributed − received, 0).
 *  Recipients  = distinct students with a verified receipt up to the end of the year; non-recipients = registered up to the end of the year − recipients.
 *  Applications use the Final Application status: pending = submitted / under review, waiting = correction required / documents verified (awaiting a decision).
 */
export async function collegeStats(fy: number, collegeId?: number | number[] | null): Promise<CollegeStats[]> {
  const { start, end } = fyRange(fy);
  const prev = fyRange(fy - 1);
  const ids = collegeId == null ? null : Array.isArray(collegeId) ? collegeId : [collegeId];
  const cf = (col: string) => (ids ? Prisma.sql`AND ${Prisma.raw(col)} IN (${Prisma.join(ids)})` : Prisma.empty);

  const [colleges, reg, pend, fees, rec, awd, apps, unmatched] = await Promise.all([
    prisma.college.findMany({ where: { deletedAt: null, ...(ids ? { id: { in: ids } } : {}) }, select: { id: true, name: true, university: true }, orderBy: { name: "asc" } }),
    prisma.$queryRaw<any[]>`
      SELECT sp."collegeId" AS id, count(*)::int AS total,
        count(*) FILTER (WHERE s.status = 'REGISTERED' AND s."registeredAt" >= ${start} AND s."registeredAt" < ${end})::int AS reg,
        count(*) FILTER (WHERE s.status = 'REGISTERED' AND s."registeredAt" >= ${prev.start} AND s."registeredAt" < ${prev.end})::int AS prev,
        count(*) FILTER (WHERE s.status = 'REGISTERED' AND s."registeredAt" < ${end})::int AS "regTill"
      FROM "Student" s JOIN "StudentProfile" sp ON sp."studentId" = s.id
      WHERE s."deletedAt" IS NULL AND sp."collegeId" IS NOT NULL ${cf('sp."collegeId"')} GROUP BY 1`,
    prisma.$queryRaw<any[]>`
      SELECT sp."collegeId" AS id, count(DISTINCT p."studentId")::int AS n
      FROM "Payment" p JOIN "StudentProfile" sp ON sp."studentId" = p."studentId"
      WHERE p."status"::text = 'PENDING_VERIFICATION' ${cf('sp."collegeId"')} GROUP BY 1`,
    prisma.$queryRaw<any[]>`
      SELECT e."collegeId" AS id, COALESCE(sum(e."amount"),0)::float8 AS total, count(*) FILTER (WHERE e."type"::text <> 'ADJUSTMENT')::int AS n
      FROM "LedgerEntry" e LEFT JOIN "LedgerEntry" a ON a."id" = e."adjustsEntryId"
      WHERE COALESCE(a."type"::text, e."type"::text) = 'REGISTRATION_FEE' AND e."createdAt" >= ${start} AND e."createdAt" < ${end} AND e."collegeId" IS NOT NULL ${cf('e."collegeId"')} GROUP BY 1`,
    prisma.$queryRaw<any[]>`
      SELECT r."collegeId" AS id,
        COALESCE(sum(r."amount") FILTER (WHERE r.status::text = 'VERIFIED' AND r."paymentDate" >= ${start} AND r."paymentDate" < ${end}),0)::float8 AS received,
        count(*) FILTER (WHERE r.status::text = 'VERIFIED' AND r."paymentDate" >= ${start} AND r."paymentDate" < ${end})::int AS txns,
        count(DISTINCT r."studentId") FILTER (WHERE r.status::text = 'VERIFIED' AND r."studentId" IS NOT NULL AND r."paymentDate" < ${end})::int AS recipients,
        count(*) FILTER (WHERE r.status::text = 'PENDING')::int AS "pendingN",
        COALESCE(sum(r."amount") FILTER (WHERE r.status::text = 'PENDING'),0)::float8 AS "pendingAmt"
      FROM "ScholarshipReceipt" r WHERE true ${cf('r."collegeId"')} GROUP BY 1`,
    prisma.$queryRaw<any[]>`
      SELECT sp."collegeId" AS id, COALESCE(sum(a."amount"),0)::float8 AS distributed
      FROM "ScholarshipAward" a JOIN "ScholarshipApplication" ap ON ap.id = a."applicationId" JOIN "StudentProfile" sp ON sp."studentId" = ap."studentId"
      WHERE a."verificationStatus"::text = 'APPROVED' AND a."awardDate" >= ${start} AND a."awardDate" < ${end} ${cf('sp."collegeId"')} GROUP BY 1`,
    prisma.$queryRaw<any[]>`
      SELECT sp."collegeId" AS id,
        count(*) FILTER (WHERE fa.status::text = 'REJECTED')::int AS rejected,
        count(*) FILTER (WHERE fa.status::text IN ('SUBMITTED','UNDER_REVIEW'))::int AS pending,
        count(*) FILTER (WHERE fa.status::text IN ('CORRECTION_REQUIRED','DOCUMENTS_VERIFIED'))::int AS waiting,
        count(*) FILTER (WHERE fa."submittedAt" IS NULL)::int AS "notDone"
      FROM "Student" s JOIN "StudentProfile" sp ON sp."studentId" = s.id LEFT JOIN "FinalApplication" fa ON fa."studentId" = s.id
      WHERE s."deletedAt" IS NULL AND s.status = 'REGISTERED' AND s."registeredAt" < ${end} ${cf('sp."collegeId"')} GROUP BY 1`,
    prisma.$queryRaw<any[]>`
      SELECT r."collegeId" AS id, count(*)::int AS n FROM "ScholarshipReceipt" r WHERE r."studentId" IS NULL AND r.status::text <> 'REJECTED' ${cf('r."collegeId"')} GROUP BY 1`,
  ]);
  const by = (rows: any[]) => new Map(rows.map((r) => [Number(r.id), r]));
  const [R, P, F, S, A, W, U] = [by(reg), by(pend), by(fees), by(rec), by(awd), by(apps), by(unmatched)];
  return colleges.map((c) => {
    const r = R.get(c.id) ?? {}, s = S.get(c.id) ?? {}, a = W.get(c.id) ?? {};
    const registered = num(r.reg), prevReg = num(r.prev), distributed = num(A.get(c.id)?.distributed), received = num(s.received);
    return {
      collegeId: c.id, collegeName: c.name, university: c.university ?? null, fy, fyLabel: fyLabel(fy),
      totalStudents: num(r.total), registeredStudents: registered, verifiedRegistrations: registered, pendingRegistrations: num(P.get(c.id)?.n), previousYearRegistered: prevReg,
      growthPercent: prevReg > 0 ? Number((((registered - prevReg) / prevReg) * 100).toFixed(1)) : null,
      registrationFees: num(F.get(c.id)?.total), feeTransactions: num(F.get(c.id)?.n),
      recipients: num(s.recipients), nonRecipients: Math.max(num(r.regTill) - num(s.recipients), 0), unmatchedReceipts: num(U.get(c.id)?.n),
      rejectedApplications: num(a.rejected), pendingApplications: num(a.pending), waitingApplications: num(a.waiting), notCompleted: num(a.notDone),
      amountReceived: received, amountDistributed: distributed, outstanding: Math.max(Number((distributed - received).toFixed(2)), 0),
      pendingReceiptCount: num(s.pendingN), pendingReceiptAmount: num(s.pendingAmt), receiptTransactions: num(s.txns),
    };
  });
}

export const sumStats = (rows: CollegeStats[]) => {
  const t: Record<string, number> = {};
  for (const r of rows) for (const [k, v] of Object.entries(r)) if (typeof v === "number" && !["collegeId", "fy", "growthPercent"].includes(k)) t[k] = (t[k] ?? 0) + v;
  const prev = t.previousYearRegistered ?? 0;
  return { ...t, growthPercent: prev > 0 ? Number((((t.registeredStudents - prev) / prev) * 100).toFixed(1)) : null } as Record<string, number | null>;
};

/** Financial years that have data (for the year filter). */
export async function availableYears(collegeId?: number | null): Promise<Array<{ fy: number; label: string }>> {
  const cur = currentFy();
  const rows = await prisma.$queryRaw<Array<{ y: number }>>`
    SELECT min(extract(year from (d - interval '4 months')))::int AS y FROM (
      SELECT s."registeredAt" AS d FROM "Student" s LEFT JOIN "StudentProfile" sp ON sp."studentId" = s.id WHERE s."registeredAt" IS NOT NULL AND (${collegeId ?? null}::int IS NULL OR sp."collegeId" = ${collegeId ?? null}::int)
      UNION ALL SELECT r."paymentDate" FROM "ScholarshipReceipt" r WHERE (${collegeId ?? null}::int IS NULL OR r."collegeId" = ${collegeId ?? null}::int)) t`;
  const first = Math.min(rows[0]?.y ?? cur, cur);
  const out: Array<{ fy: number; label: string }> = [];
  for (let y = cur; y >= Math.max(first, cur - 10); y--) out.push({ fy: y, label: fyLabel(y) });
  return out;
}
