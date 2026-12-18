import { prisma, Prisma, Tx } from "../lib/prisma";
import { badRequest, notFound } from "../lib/http";
import { randomUUID } from "node:crypto";

/** Reporting year runs May → April. fy=2026 means 1 May 2026 – 30 Apr 2027 ("2026-27"). */
export const fyLabel = (fy: number) => `${fy}-${String((fy + 1) % 100).padStart(2, "0")}`;
export const fyOfDate = (d: Date) => (d.getUTCMonth() >= 4 ? d.getUTCFullYear() : d.getUTCFullYear() - 1);
export const currentFy = () => fyOfDate(new Date());
export const fyRange = (fy: number) => ({ start: new Date(Date.UTC(fy, 4, 1)), end: new Date(Date.UTC(fy + 1, 4, 1)) }); // [start, end)

type Post = {
  type: "REGISTRATION_FEE" | "SCHOLARSHIP_RECEIPT" | "ADJUSTMENT";
  amount: number; previousAmount?: number; refType: string; refId: string; txnRef?: string | null;
  studentId?: string | null; collegeId?: number | null; createdById?: string | null; verifiedById?: string | null; reason?: string; adjustsEntryId?: string; at?: Date;
};

/** Appends one immutable ledger entry. Idempotent per (type, refType, refId), so a retried request can never double-count. */
export async function postLedger(tx: Tx, e: Post) {
  const prev = e.previousAmount ?? 0;
  const next = Number((prev + e.amount).toFixed(2));
  await tx.ledgerEntry.createMany({
    skipDuplicates: true,
    data: [{ id: randomUUID(), type: e.type, amount: e.amount, previousAmount: prev, newAmount: next, difference: e.amount, txnRef: e.txnRef ?? null, refType: e.refType, refId: e.refId, studentId: e.studentId ?? null, collegeId: e.collegeId ?? null, createdById: e.createdById ?? null, verifiedById: e.verifiedById ?? null, reason: e.reason, adjustsEntryId: e.adjustsEntryId, ...(e.at ? { createdAt: e.at } : {}) }],
  });
}

export const collegeOfStudent = async (tx: Tx, studentId: string) =>
  (await tx.studentProfile.findUnique({ where: { studentId }, select: { collegeId: true } }))?.collegeId ?? null;

/** Correction of an earlier entry — never an overwrite. Writes a new ADJUSTMENT row holding previous / new / difference. */
export async function adjustEntry(entryId: string, newAmount: number, reason: string, userId: string) {
  if (!(newAmount >= 0)) throw badRequest("New amount cannot be negative");
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "LedgerEntry" WHERE id = ${entryId} FOR UPDATE`;
    if (!locked.length) throw notFound("Ledger entry not found");
    const entry = await tx.ledgerEntry.findUniqueOrThrow({ where: { id: entryId } });
    if (entry.type === "ADJUSTMENT") throw badRequest("Adjust the original transaction, not an adjustment");
    const adj = await tx.ledgerEntry.aggregate({ where: { adjustsEntryId: entryId }, _sum: { amount: true } });
    const effective = Number(entry.amount) + Number(adj._sum.amount ?? 0);
    const diff = Number((newAmount - effective).toFixed(2));
    if (diff === 0) throw badRequest("The new amount equals the current amount");
    const id = randomUUID();
    await tx.ledgerEntry.create({
      data: { id, type: "ADJUSTMENT", amount: diff, previousAmount: effective, newAmount, difference: diff, txnRef: entry.txnRef, refType: "Adjustment", refId: id, studentId: entry.studentId, collegeId: entry.collegeId, createdById: userId, verifiedById: userId, reason, adjustsEntryId: entryId },
    });
    return { id, previous: effective, next: newAmount, difference: diff };
  });
}

export interface FinanceTotals { registrationFees: number; scholarshipReceived: number; adjustments: number; transactions: number }

/** Server-side totals from the ledger. An adjustment is attributed to the type of the entry it corrects. */
export async function ledgerTotals(opts: { collegeId?: number | null; from?: Date; to?: Date }): Promise<FinanceTotals> {
  const rows = await prisma.$queryRaw<Array<{ k: string; total: number; n: number }>>`
    SELECT COALESCE(a."type"::text, e."type"::text) AS k, COALESCE(sum(e."amount"),0)::float8 AS total, count(*)::int AS n
    FROM "LedgerEntry" e LEFT JOIN "LedgerEntry" a ON a."id" = e."adjustsEntryId"
    WHERE (${opts.collegeId ?? null}::int IS NULL OR e."collegeId" = ${opts.collegeId ?? null}::int)
      AND (${opts.from ?? null}::timestamp IS NULL OR e."createdAt" >= ${opts.from ?? null}::timestamp)
      AND (${opts.to ?? null}::timestamp IS NULL OR e."createdAt" < ${opts.to ?? null}::timestamp)
    GROUP BY 1`;
  const get = (k: string) => rows.find((r) => r.k === k)?.total ?? 0;
  const adj = await prisma.ledgerEntry.aggregate({ where: { type: "ADJUSTMENT", ...(opts.collegeId ? { collegeId: opts.collegeId } : {}), ...(opts.from || opts.to ? { createdAt: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lt: opts.to } : {}) } } : {}) }, _sum: { amount: true } });
  return { registrationFees: get("REGISTRATION_FEE"), scholarshipReceived: get("SCHOLARSHIP_RECEIPT"), adjustments: Number(adj._sum.amount ?? 0), transactions: rows.reduce((a, r) => a + r.n, 0) };
}

/** Reconciles the ledger with the source records. Both differences must be 0.00 for a clean audit. */
export async function reconcile(collegeId?: number | null) {
  const cw = collegeId ? Prisma.sql`AND sp."collegeId" = ${collegeId}` : Prisma.empty;
  const [src] = await prisma.$queryRaw<Array<{ fees: number; refunds: number }>>`
    SELECT COALESCE(sum(p."amount") FILTER (WHERE p."status"::text IN ('SUCCESS','REFUNDED')),0)::float8 AS fees,
           COALESCE(sum(p."amount") FILTER (WHERE p."status"::text = 'REFUNDED'),0)::float8 AS refunds
    FROM "Payment" p LEFT JOIN "StudentProfile" sp ON sp."studentId" = p."studentId" WHERE p."purpose" = 'REGISTRATION_FEE' ${cw}`;
  const rc = await prisma.scholarshipReceipt.aggregate({ where: { status: "VERIFIED", ...(collegeId ? { collegeId } : {}) }, _sum: { amount: true } });
  const t = await ledgerTotals({ collegeId });
  // Manual Super-Admin adjustments intentionally differ from the source records; they are reported separately, never hidden.
  const manual = await prisma.$queryRaw<Array<{ k: string; total: number }>>`
    SELECT COALESCE(o."type"::text,'?') AS k, COALESCE(sum(e."amount"),0)::float8 AS total
    FROM "LedgerEntry" e JOIN "LedgerEntry" o ON o."id" = e."adjustsEntryId"
    WHERE e."type"::text = 'ADJUSTMENT' AND e."refType" = 'Adjustment' AND (${collegeId ?? null}::int IS NULL OR e."collegeId" = ${collegeId ?? null}::int) GROUP BY 1`;
  const man = (k: string) => manual.find((m) => m.k === k)?.total ?? 0;
  t.registrationFees -= man("REGISTRATION_FEE");
  t.scholarshipReceived -= man("SCHOLARSHIP_RECEIPT");
  const expectedFees = src.fees - src.refunds;
  return {
    registrationFees: { ledger: t.registrationFees, source: expectedFees, difference: Number((t.registrationFees - expectedFees).toFixed(2)) },
    scholarshipReceipts: { ledger: t.scholarshipReceived, source: Number(rc._sum.amount ?? 0), difference: Number((t.scholarshipReceived - Number(rc._sum.amount ?? 0)).toFixed(2)) },
    manualAdjustments: { registrationFees: man("REGISTRATION_FEE"), scholarshipReceipts: man("SCHOLARSHIP_RECEIPT") },
    clean: Math.abs(t.registrationFees - expectedFees) < 0.005 && Math.abs(t.scholarshipReceived - Number(rc._sum.amount ?? 0)) < 0.005,
  };
}
