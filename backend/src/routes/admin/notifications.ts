import { Router } from "express";
import { z } from "zod";
import { prisma, Prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { audit } from "../../lib/audit";
import { requirePermission, studentScope } from "../../middleware/auth";
import { notifyUsers, NotificationType } from "../../services/notify";
import { sendDeadlineAlerts } from "../../services/alerts";

const router = Router();
router.use(requirePermission("notifications.send"));

const sendBody = z
  .object({
    audience: z.enum(["ALL", "REGISTERED", "COLLEGE", "SELECTED"]),
    collegeId: z.coerce.number().int().optional(),
    studentIds: z.array(z.string()).max(2000).optional(),
    type: z.enum(["ANNOUNCEMENT", "DOCUMENTS_REQUIRED", "DEADLINE_ALERT", "CERTIFICATE_READY"]).default("ANNOUNCEMENT"),
    title: z.string().trim().min(3).max(150),
    message: z.string().trim().min(3).max(1500),
  })
  .refine((b) => b.audience !== "COLLEGE" || b.collegeId, { message: "Choose a college", path: ["collegeId"] })
  .refine((b) => b.audience !== "SELECTED" || b.studentIds?.length, { message: "Select at least one student", path: ["studentIds"] });

router.post(
  "/send",
  validate({ body: sendBody }),
  asyncHandler(async (req, res) => {
    const b = req.body as z.infer<typeof sendBody>;
    const and: Prisma.StudentWhereInput[] = [{ deletedAt: null, user: { isActive: true } }, studentScope(req.user!)];
    if (b.audience === "REGISTERED") and.push({ status: "REGISTERED" });
    if (b.audience === "COLLEGE") and.push({ profile: { is: { collegeId: b.collegeId } } });
    if (b.audience === "SELECTED") and.push({ id: { in: b.studentIds } });
    const students = await prisma.student.findMany({ where: { AND: and }, select: { userId: true } });
    if (!students.length) throw badRequest("No matching students to notify");
    const { count } = await notifyUsers(students.map((s) => s.userId), { type: NotificationType[b.type], title: b.title, message: b.message, data: { sentBy: req.user!.id } });
    await audit(req, { action: "notification.send", entity: "Notification", details: { audience: b.audience, collegeId: b.collegeId ?? null, count, title: b.title } });
    res.status(201).json({ recipients: count });
  })
);

router.post(
  "/deadline-alerts",
  validate({ body: z.object({ withinDays: z.coerce.number().int().min(1).max(60).default(7) }) }),
  asyncHandler(async (req, res) => {
    const r = await sendDeadlineAlerts(req.body.withinDays);
    await audit(req, { action: "notification.deadline_alerts", entity: "Notification", details: r });
    res.json(r);
  })
);

/** What was sent and how it fared (in-app / e-mail / SMS / WhatsApp delivery status). */
router.get(
  "/history",
  validate({ query: pageQuery }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where = { action: { in: ["notification.send", "notification.deadline_alerts"] } };
    const [items, total, delivery] = await Promise.all([
      prisma.adminActivityLog.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q), include: { user: { select: { loginId: true, fullName: true } } } }),
      prisma.adminActivityLog.count({ where }),
      prisma.notification.groupBy({ by: ["channel", "status"], where: { createdAt: { gte: new Date(Date.now() - 30 * 864e5) } }, _count: { _all: true } }),
    ]);
    res.json(plain({ ...paged(items, total, q), delivery30d: delivery.map((d) => ({ channel: d.channel, status: d.status, count: d._count._all })) }));
  })
);

export default router;
