import { Router } from "express";
import { z } from "zod";
import { prisma, Prisma } from "../../lib/prisma";
import { asyncHandler, idParam, notFound, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { audit } from "../../lib/audit";
import { assertStudentAccess, requirePermission, requireSuperAdmin, studentScope } from "../../middleware/auth";
import { recordOfflinePayment, reconcilePayment, refundPayment } from "../../services/payments";
import { renderReceiptPdf } from "../../services/documents-pdf";

const router = Router();
router.use(requirePermission("payments.view"));

router.get(
  "/",
  validate({
    query: pageQuery.extend({
      q: z.string().trim().max(100).optional(),
      status: z.enum(["CREATED", "PENDING", "SUCCESS", "FAILED", "REFUNDED"]).optional(),
      collegeId: z.coerce.number().int().optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const and: Prisma.PaymentWhereInput[] = [{ student: { deletedAt: null, ...studentScope(req.user!) } }];
    if (q.status) and.push({ status: q.status });
    if (q.collegeId) and.push({ student: { profile: { is: { collegeId: q.collegeId } } } });
    if (q.from || q.to) and.push({ createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: new Date(q.to.getTime() + 864e5 - 1) } : {}) } });
    if (q.q) {
      const c = { contains: q.q, mode: "insensitive" as const };
      and.push({ OR: [{ receiptNo: c }, { razorpayOrderId: c }, { transactions: { some: { razorpayPaymentId: c } } }, { student: { registrationId: c } }, { student: { profile: { is: { OR: [{ fullName: c }, { mobile: c }] } } } }] });
    }
    const where = { AND: and };
    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...pageArgs(q),
        include: {
          student: { select: { id: true, registrationId: true, profile: { select: { fullName: true, mobile: true, college: { select: { name: true } } } } } },
          transactions: { orderBy: { createdAt: "desc" }, take: 5, select: { razorpayPaymentId: true, status: true, source: true, createdAt: true } },
        },
      }),
      prisma.payment.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

router.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const sw = { deletedAt: null, ...studentScope(req.user!) };
    const groups = await prisma.payment.groupBy({ by: ["status"], where: { student: sw }, _count: { _all: true }, _sum: { amount: true } });
    res.json(plain(Object.fromEntries(groups.map((g) => [g.status, { count: g._count._all, amount: Number(g._sum.amount ?? 0) }]))));
  })
);

router.get(
  "/:id/receipt",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const p = await prisma.payment.findFirst({ where: { id: req.params.id, status: { in: ["SUCCESS", "REFUNDED"] } } });
    if (!p) throw notFound("Receipt not available for this payment");
    await assertStudentAccess(req.user!, p.studentId);
    const { pdf, fileName } = await renderReceiptPdf(p.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(pdf);
  })
);

router.post(
  "/:id/reconcile",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const p = await prisma.payment.findUnique({ where: { id: req.params.id } });
    if (!p) throw notFound();
    await assertStudentAccess(req.user!, p.studentId);
    const result = await reconcilePayment(p.id);
    await audit(req, { action: "payment.reconcile", entity: "Payment", entityId: p.id, details: result });
    res.json(result);
  })
);

// ─────────── Super Admin only ───────────

router.post(
  "/:id/refund",
  requireSuperAdmin,
  validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5).max(300) }) }),
  asyncHandler(async (req, res) => {
    res.json(plain(await refundPayment(req.params.id, req.body.reason, req.user!.id)));
  })
);

router.post(
  "/offline",
  requireSuperAdmin,
  validate({ body: z.object({ studentId: z.string(), amount: z.coerce.number().positive().max(1e6), reference: z.string().trim().min(3).max(100) }) }),
  asyncHandler(async (req, res) => {
    const p = await recordOfflinePayment({ ...req.body, byUserId: req.user!.id });
    await audit(req, { action: "payment.offline", entity: "Payment", entityId: p.id, details: { studentId: req.body.studentId, amount: req.body.amount, reference: req.body.reference } });
    res.status(201).json(plain(p));
  })
);

export default router;
