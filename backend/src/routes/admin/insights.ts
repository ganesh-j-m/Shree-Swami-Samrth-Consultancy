import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { audit } from "../../lib/audit";
import { hasPermission, requirePermission, requireSuperAdmin, studentScope } from "../../middleware/auth";
import { adminOverview, analytics } from "../../services/stats";
import { buildReport, REPORT_TYPES, reportQuery, sendReport, type ReportType } from "../../services/reports";

const router = Router();

/** Dashboard counters — available to every staff member, automatically limited to their college scope. */
router.get("/overview", asyncHandler(async (req, res) => res.json(plain(await adminOverview(req.user!)))));

router.get(
  "/analytics",
  requirePermission("reports.view"),
  asyncHandler(async (req, res) => res.json(plain(await analytics(req.user!))))
);

router.get(
  "/reports/:type",
  requirePermission("reports.view"),
  validate({ params: z.object({ type: z.enum(REPORT_TYPES) }), query: reportQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<z.infer<typeof reportQuery>>(req);
    const type = req.params.type as ReportType;
    const report = await buildReport(type, q, req.user!);
    if (q.format !== "json") await audit(req, { action: "report.download", entity: "Report", details: { type, format: q.format, rows: report.rows.length } });
    await sendReport(res, report, q.format, `report-${type}`);
  })
);

// ─────────── Activity log (Super Admin) ───────────

router.get(
  "/activity",
  requireSuperAdmin,
  validate({ query: pageQuery.extend({ userId: z.string().optional(), entity: z.string().max(60).optional(), action: z.string().max(60).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where = { ...(q.userId ? { userId: q.userId } : {}), ...(q.entity ? { entity: q.entity } : {}), ...(q.action ? { action: { contains: q.action } } : {}) };
    const [items, total] = await Promise.all([
      prisma.adminActivityLog.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q), include: { user: { select: { loginId: true, fullName: true } } } }),
      prisma.adminActivityLog.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

// ─────────── Global search ───────────

router.get(
  "/search",
  validate({ query: z.object({ q: z.string().trim().min(2).max(80) }) }),
  asyncHandler(async (req, res) => {
    const { q } = vq<{ q: string }>(req);
    const u = req.user!;
    const c = { contains: q, mode: "insensitive" as const };
    const [students, scholarships, colleges] = await Promise.all([
      hasPermission(u, "students.view")
        ? prisma.student.findMany({
            where: { deletedAt: null, ...studentScope(u), OR: [{ registrationId: c }, { user: { loginId: c } }, { profile: { is: { OR: [{ fullName: c }, { mobile: c }, { prn: c }, { email: c }] } } }] },
            take: 6,
            select: { id: true, registrationId: true, profile: { select: { fullName: true, mobile: true } } },
          })
        : [],
      prisma.scholarship.findMany({ where: { deletedAt: null, OR: [{ name: c }, { provider: c }] }, take: 5, select: { id: true, name: true, provider: true } }),
      prisma.college.findMany({ where: { deletedAt: null, name: c }, take: 5, select: { id: true, name: true } }),
    ]);
    res.json(plain({ students, scholarships, colleges }));
  })
);

export default router;
export { badRequest };
