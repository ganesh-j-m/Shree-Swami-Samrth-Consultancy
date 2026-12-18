import { Router } from "express";
import { z } from "zod";
import { prisma, Prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, notFound, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { audit } from "../../lib/audit";
import { requirePermission, requireRole } from "../../middleware/auth";
import { adjustEntry, currentFy, fyLabel, fyRange, reconcile } from "../../services/ledger";
import { availableYears, collegeStats, sumStats, type CollegeStats } from "../../services/college-analytics";
import { rejectReceipt, verifyReceipt } from "../../services/receipts";
import { brandedTablePdf, brandedXlsx, type Cell } from "../../services/brand";
import { notifyUsers, NotificationType } from "../../services/notify";

const router = Router();
const fyQ = z.object({ fy: z.coerce.number().int().min(2000).max(2100).optional(), collegeId: z.coerce.number().int().optional() });
const scopeIds = (u: Express.Request["user"]) => (u && u.role !== "SUPER_ADMIN" && u.collegeScope.length ? u.collegeScope : null);
const canCollege = (u: any, id: number) => !scopeIds(u) || scopeIds(u)!.includes(id);
const money = (n: number) => n.toFixed(2);
const view = requirePermission("finance.audit", "payments.verify", "reports.view");

router.get("/summary", view, validate({ query: fyQ }), asyncHandler(async (req, res) => {
  const q = vq<z.infer<typeof fyQ>>(req);
  const fy = q.fy ?? currentFy();
  const rows = await collegeStats(fy, scopeIds(req.user!));
  const totals = sumStats(rows);
  const recent = await prisma.adminActivityLog.findMany({ where: { OR: [{ action: { startsWith: "receipt." } }, { action: { startsWith: "ledger." } }, { action: { startsWith: "payment_qr." } }] }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, action: true, entityId: true, details: true, createdAt: true, userId: true } });
  const users = await prisma.user.findMany({ where: { id: { in: recent.map((r) => r.userId).filter((x): x is string => !!x) } }, select: { id: true, fullName: true, loginId: true } });
  const nm = new Map(users.map((u) => [u.id, u.fullName ?? u.loginId]));
  const [fin] = await prisma.$queryRaw<Array<{ n: number; last: Date | null }>>`SELECT count(*)::int AS n, max("createdAt") AS last FROM "LedgerEntry"`;
  res.json(plain({ fy, label: fyLabel(fy), years: await availableYears(), colleges: rows, totals, totalColleges: rows.length, totalTransactions: fin.n, lastLedgerChange: fin.last, recentChanges: recent.map((r) => ({ ...r, by: r.userId ? nm.get(r.userId) : null })), serverTime: new Date().toISOString() }));
}));

router.get("/colleges/:id", view, validate({ params: z.object({ id: z.coerce.number().int() }), query: fyQ }), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!canCollege(req.user, id)) throw notFound();
  const fy = vq<z.infer<typeof fyQ>>(req).fy ?? currentFy();
  const [stats] = await collegeStats(fy, id);
  if (!stats) throw notFound("College not found");
  const { start, end } = fyRange(fy);
  const [monthly, receipts, ledger, rec] = await Promise.all([
    prisma.$queryRaw<any[]>`
      SELECT to_char(m, 'Mon YY') AS month, m,
        (SELECT count(*)::int FROM "Student" s JOIN "StudentProfile" sp ON sp."studentId" = s.id WHERE sp."collegeId" = ${id} AND s.status = 'REGISTERED' AND date_trunc('month', s."registeredAt") = m) AS registrations,
        (SELECT COALESCE(sum(r.amount),0)::float8 FROM "ScholarshipReceipt" r WHERE r."collegeId" = ${id} AND r.status::text = 'VERIFIED' AND date_trunc('month', r."paymentDate") = m) AS received
      FROM generate_series(make_timestamp(${fy}::int, 5, 1, 0, 0, 0), make_timestamp(${fy}::int + 1, 4, 1, 0, 0, 0), interval '1 month') m ORDER BY m`,
    prisma.scholarshipReceipt.findMany({ where: { collegeId: id }, orderBy: { createdAt: "desc" }, take: 15 }),
    prisma.ledgerEntry.findMany({ where: { collegeId: id }, orderBy: { createdAt: "desc" }, take: 15 }),
    reconcile(id),
  ]);
  res.json(plain({ stats, monthly, receipts, ledger, reconciliation: rec, years: await availableYears(id) }));
}));

// ── Scholarship receipts (entered by colleges, verified here) ──
const rcQuery = pageQuery.extend({ status: z.enum(["PENDING", "VERIFIED", "REJECTED", "ALL"]).default("PENDING"), collegeId: z.coerce.number().int().optional(), q: z.string().trim().max(80).optional() });
router.get("/receipts", requirePermission("payments.verify", "finance.audit"), validate({ query: rcQuery }), asyncHandler(async (req, res) => {
  const q = vq<z.infer<typeof rcQuery>>(req);
  const sc = scopeIds(req.user!);
  const and: Prisma.ScholarshipReceiptWhereInput[] = [];
  if (sc) and.push({ collegeId: { in: sc } });
  if (q.collegeId) and.push({ collegeId: q.collegeId });
  if (q.status !== "ALL") and.push({ status: q.status });
  if (q.q) { const c = { contains: q.q, mode: "insensitive" as const }; and.push({ OR: [{ studentName: c }, { txnRef: c }, { studentMobile: { contains: q.q } }] }); }
  const where = { AND: and };
  const [items, total] = await Promise.all([prisma.scholarshipReceipt.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q) }), prisma.scholarshipReceipt.count({ where })]);
  const cs = await prisma.college.findMany({ where: { id: { in: items.map((i) => i.collegeId) } }, select: { id: true, name: true } });
  const users = await prisma.user.findMany({ where: { id: { in: items.flatMap((i) => [i.createdById, i.verifiedById]).filter((x): x is string => !!x) } }, select: { id: true, fullName: true, loginId: true } });
  const cn = new Map(cs.map((c) => [c.id, c.name])), un = new Map(users.map((u) => [u.id, u.fullName ?? u.loginId]));
  res.json(plain(paged(items.map((i) => ({ ...i, collegeName: cn.get(i.collegeId), enteredBy: un.get(i.createdById), verifiedBy: i.verifiedById ? un.get(i.verifiedById) : null, matched: !!i.studentId })), total, q)));
}));

const rcAct = (kind: "verify" | "reject") =>
  asyncHandler(async (req, res) => {
    const r = await prisma.scholarshipReceipt.findUnique({ where: { id: req.params.id } });
    if (!r) throw notFound();
    if (!canCollege(req.user, r.collegeId)) throw notFound();
    if (kind === "verify") await verifyReceipt(r.id, req.user!.id, req.body.remarks);
    else await rejectReceipt(r.id, req.user!.id, req.body.reason);
    await audit(req, { action: `receipt.${kind}`, entity: "ScholarshipReceipt", entityId: r.id, details: { txnRef: r.txnRef, amount: Number(r.amount), collegeId: r.collegeId } });
    const collegeUsers = await prisma.user.findMany({ where: { isActive: true, role: { name: "COLLEGE" }, collegeScope: { has: r.collegeId } }, select: { id: true } });
    await notifyUsers(collegeUsers.map((u) => u.id), { type: NotificationType.SCHOLARSHIP_PAYMENT_RECEIVED, title: kind === "verify" ? "Scholarship receipt verified" : "Scholarship receipt rejected", message: `${r.studentName} – ₹${Number(r.amount).toLocaleString("en-IN")} (${r.txnRef})${kind === "reject" ? ": " + req.body.reason : ""}` }, { skipExternal: true });
    res.json({ ok: true });
  });
router.post("/receipts/:id/verify", requirePermission("payments.verify"), validate({ body: z.object({ remarks: z.string().trim().max(300).optional() }) }), rcAct("verify"));
router.post("/receipts/:id/reject", requirePermission("payments.verify"), validate({ body: z.object({ reason: z.string().trim().min(5).max(300) }) }), rcAct("reject"));

// ── Immutable ledger ──
const ledQuery = pageQuery.extend({ collegeId: z.coerce.number().int().optional(), type: z.enum(["REGISTRATION_FEE", "SCHOLARSHIP_RECEIPT", "ADJUSTMENT"]).optional(), fy: z.coerce.number().int().optional(), q: z.string().trim().max(80).optional() });
async function ledgerRows(u: any, q: z.infer<typeof ledQuery>, take?: { skip: number; take: number }) {
  const sc = scopeIds(u);
  const and: Prisma.LedgerEntryWhereInput[] = [];
  if (sc) and.push({ collegeId: { in: sc } });
  if (q.collegeId) and.push({ collegeId: q.collegeId });
  if (q.type) and.push({ type: q.type });
  if (q.fy) { const r = fyRange(q.fy); and.push({ createdAt: { gte: r.start, lt: r.end } }); }
  if (q.q) and.push({ OR: [{ txnRef: { contains: q.q, mode: "insensitive" } }, { studentId: q.q }, { id: q.q }] });
  const where = { AND: and };
  const [items, total] = await Promise.all([prisma.ledgerEntry.findMany({ where, orderBy: { createdAt: "desc" }, ...(take ?? {}) }), prisma.ledgerEntry.count({ where })]);
  const cs = await prisma.college.findMany({ select: { id: true, name: true } });
  const users = await prisma.user.findMany({ where: { id: { in: items.flatMap((i) => [i.createdById, i.verifiedById]).filter((x): x is string => !!x) } }, select: { id: true, fullName: true, loginId: true } });
  const cn = new Map(cs.map((c) => [c.id, c.name])), un = new Map(users.map((x) => [x.id, x.fullName ?? x.loginId]));
  return { items: items.map((i) => ({ ...i, collegeName: i.collegeId ? cn.get(i.collegeId) ?? "" : "", createdBy: i.createdById ? un.get(i.createdById) ?? "" : "System", verifiedBy: i.verifiedById ? un.get(i.verifiedById) ?? "" : "" })), total };
}
router.get("/ledger", requirePermission("finance.audit"), validate({ query: ledQuery }), asyncHandler(async (req, res) => {
  const q = vq<z.infer<typeof ledQuery>>(req);
  const { items, total } = await ledgerRows(req.user, q, pageArgs(q));
  res.json(plain(paged(items, total, q)));
}));

router.post("/ledger/:id/adjust", requireRole("SUPER_ADMIN"), validate({ body: z.object({ newAmount: z.coerce.number().min(0).max(100_000_000), reason: z.string().trim().min(10).max(300) }) }), asyncHandler(async (req, res) => {
  const out = await adjustEntry(req.params.id, req.body.newAmount, req.body.reason, req.user!.id);
  await audit(req, { action: "ledger.adjust", entity: "LedgerEntry", entityId: req.params.id, details: { ...out, reason: req.body.reason } });
  res.status(201).json(out);
}));

router.get("/reconcile", requirePermission("finance.audit"), validate({ query: fyQ }), asyncHandler(async (req, res) => {
  const id = vq<z.infer<typeof fyQ>>(req).collegeId ?? null;
  if (id && !canCollege(req.user, id)) throw notFound();
  res.json(await reconcile(id));
}));

// ── Branded audit reports ──
const repQ = fyQ.extend({ scope: z.enum(["consolidated", "college"]).default("consolidated"), format: z.enum(["pdf", "xlsx"]).default("pdf") });
router.get("/reports/audit", requirePermission("finance.audit"), validate({ query: repQ }), asyncHandler(async (req, res) => {
  const q = vq<z.infer<typeof repQ>>(req);
  const fy = q.fy ?? currentFy();
  let spec;
  if (q.scope === "college") {
    if (!q.collegeId) throw badRequest("Choose a college");
    if (!canCollege(req.user, q.collegeId)) throw notFound();
    const col = await prisma.college.findUnique({ where: { id: q.collegeId }, select: { name: true } });
    const { items } = await ledgerRows(req.user, { collegeId: q.collegeId, fy, page: 1, pageSize: 100 } as any);
    const rc = await reconcile(q.collegeId);
    spec = {
      title: `Financial Audit – ${col?.name ?? "College"}`, subtitle: `Reporting year ${fyLabel(fy)} (May–April)  |  Reconciliation: fees diff ${money(rc.registrationFees.difference)}, receipts diff ${money(rc.scholarshipReceipts.difference)}, manual adjustments ${money(rc.manualAdjustments.registrationFees + rc.manualAdjustments.scholarshipReceipts)}`,
      columns: ["Date & time", "Entry ID", "Type", "Txn ref", "Student ID", "Previous", "New", "Difference", "Updated by", "Verified by", "Reason"],
      widths: [1.5, 1.4, 1.3, 1.3, 1.4, 0.9, 0.9, 0.9, 1.1, 1.1, 2],
      rows: items.slice().reverse().map((e): Cell[] => [new Date(e.createdAt).toLocaleString("en-IN"), e.id.slice(0, 8), e.type, e.txnRef ?? "", e.studentId?.slice(0, 8) ?? "", money(Number(e.previousAmount)), money(Number(e.newAmount)), money(Number(e.difference)), e.createdBy, e.verifiedBy, e.reason ?? ""]),
    };
  } else {
    const rows = await collegeStats(fy, scopeIds(req.user!));
    const t = sumStats(rows);
    const rc = await reconcile(null);
    const body: Cell[][] = rows.map((r: CollegeStats) => [r.collegeName, r.registeredStudents, money(r.registrationFees), r.recipients, money(r.amountReceived), money(r.amountDistributed), money(r.outstanding), r.pendingReceiptCount, money(r.pendingReceiptAmount), r.feeTransactions + r.receiptTransactions]);
    body.push(["TOTAL", t.registeredStudents as number, money(Number(t.registrationFees)), t.recipients as number, money(Number(t.amountReceived)), money(Number(t.amountDistributed)), money(Number(t.outstanding)), t.pendingReceiptCount as number, money(Number(t.pendingReceiptAmount)), (t.feeTransactions as number) + (t.receiptTransactions as number)]);
    spec = {
      title: "Consolidated Financial Audit Report", subtitle: `Reporting year ${fyLabel(fy)} (May–April)  |  Ledger vs source: fees diff ${money(rc.registrationFees.difference)}, receipts diff ${money(rc.scholarshipReceipts.difference)} ${rc.clean ? "(reconciled)" : "(DIFFERENCE – investigate)"}`,
      columns: ["College", "Registered", "Reg. fees (INR)", "Recipients", "Received (INR)", "Distributed (INR)", "Outstanding (INR)", "Pending receipts", "Pending amount", "Transactions"],
      widths: [3, 1, 1.3, 1, 1.3, 1.3, 1.3, 1, 1.3, 1], rows: body,
    };
  }
  await audit(req, { action: "ledger.report", entity: "Report", details: { scope: q.scope, fy, collegeId: q.collegeId, format: q.format } });
  const name = `Financial-Audit-${q.scope}-${fyLabel(fy)}.${q.format}`;
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  if (q.format === "xlsx") { res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); res.send(await brandedXlsx(spec)); }
  else { res.setHeader("Content-Type", "application/pdf"); res.send(await brandedTablePdf(spec)); }
}));

export default router;
