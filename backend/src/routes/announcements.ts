import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler, badRequest, idParam, notFound, validate } from "../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../lib/pagination";
import { audit } from "../lib/audit";
import { authenticate, enforcePasswordChange, requirePermission, requireRole } from "../middleware/auth";
import { audienceSchema, createAnnouncement, runReminders, stateOf } from "../services/announcements";

/** Announcements read by Students and College staff. Each user only ever sees rows addressed to them. */
export const userRouter = Router();
userRouter.use(authenticate, requireRole("STUDENT", "COLLEGE"), enforcePasswordChange);

userRouter.get("/", asyncHandler(async (req, res) => {
  const now = new Date();
  const rows = await prisma.announcementRecipient.findMany({
    where: { userId: req.user!.id, announcement: { publishAt: { lte: now } } },
    orderBy: { announcement: { publishAt: "desc" } }, take: 200,
    select: { id: true, readAt: true, completedAt: true, announcement: { select: { id: true, title: true, message: true, priority: true, publishAt: true, deadline: true, actionLink: true, requiresAction: true, closedAt: true } } },
  });
  const rank: Record<string, number> = { OVERDUE: 0, PENDING: 1, UNREAD: 2, READ: 3, COMPLETED: 4, CLOSED: 5 };
  const items = rows.map((r) => ({ ...r.announcement, readAt: r.readAt, completedAt: r.completedAt, state: stateOf(r.announcement, r, now) }))
    .sort((a, b) => rank[a.state] - rank[b.state] || +new Date(b.publishAt) - +new Date(a.publishAt));
  const count = (s: string) => items.filter((i) => i.state === s).length;
  res.json(plain({ items, counts: { unread: items.filter((i) => !i.readAt && i.state !== "CLOSED").length, pending: count("PENDING"), overdue: count("OVERDUE"), completed: count("COMPLETED") } }));
}));

const mine = async (userId: string, announcementId: string) => {
  const r = await prisma.announcementRecipient.findUnique({ where: { announcementId_userId: { announcementId, userId } }, include: { announcement: true } });
  if (!r || r.announcement.publishAt > new Date()) throw notFound();
  return r;
};

userRouter.post("/:id/read", validate({ params: idParam }), asyncHandler(async (req, res) => {
  const r = await mine(req.user!.id, req.params.id);
  if (!r.readAt) await prisma.announcementRecipient.update({ where: { id: r.id }, data: { readAt: new Date() } });
  res.json({ ok: true });
}));

userRouter.post("/:id/complete", validate({ params: idParam }), asyncHandler(async (req, res) => {
  const r = await mine(req.user!.id, req.params.id);
  if (!r.announcement.requiresAction) throw badRequest("This message does not need an action");
  if (r.announcement.closedAt) throw badRequest("This message was closed by the Admin");
  if (!r.completedAt) await prisma.announcementRecipient.update({ where: { id: r.id }, data: { completedAt: new Date(), readAt: r.readAt ?? new Date() } });
  res.json({ ok: true });
}));

/** Admin side (mounted under /api/admin/announcements). */
export const adminRouter = Router();
const send = requirePermission("notifications.send");

adminRouter.post("/", send, validate({ body: z.object({
  title: z.string().trim().min(3).max(150), message: z.string().trim().min(3).max(4000),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  publishAt: z.coerce.date().optional(), deadline: z.coerce.date().nullable().optional(),
  actionLink: z.string().trim().max(300).regex(/^(\/[A-Za-z0-9_\-./?=&#%]*|https:\/\/[^\s]+)$/, "Use an in-app path like /student/application or an https link").optional().or(z.literal("")),
  requiresAction: z.boolean().default(false), audience: audienceSchema,
}).refine((b) => !b.requiresAction || !!b.deadline, { message: "An action-required message needs a deadline", path: ["deadline"] }) }), asyncHandler(async (req, res) => {
  const out = await createAnnouncement(req.user!.id, { ...req.body, actionLink: req.body.actionLink || null });
  await audit(req, { action: "announcement.create", entity: "Announcement", entityId: out.id, details: { title: req.body.title, recipients: out.recipients } });
  res.status(201).json(out);
}));

adminRouter.get("/", send, validate({ query: pageQuery }), asyncHandler(async (req, res) => {
  const q = req.query as any; const pq = { page: Number(q.page ?? 1), pageSize: Number(q.pageSize ?? 20) };
  const [items, total] = await Promise.all([prisma.announcement.findMany({ orderBy: { createdAt: "desc" }, ...pageArgs(pq), include: { _count: { select: { recipients: true } } } }), prisma.announcement.count()]);
  const ids = items.map((i) => i.id);
  const agg = await prisma.$queryRaw<any[]>`SELECT "announcementId" AS id, count(*) FILTER (WHERE "readAt" IS NOT NULL)::int AS read, count(*) FILTER (WHERE "completedAt" IS NOT NULL)::int AS done FROM "AnnouncementRecipient" WHERE "announcementId" = ANY(${ids}::text[]) GROUP BY 1`;
  const m = new Map(agg.map((a) => [a.id, a]));
  res.json(plain(paged(items.map((i) => ({ ...i, recipients: i._count.recipients, read: m.get(i.id)?.read ?? 0, completed: m.get(i.id)?.done ?? 0, status: i.closedAt ? "CLOSED" : i.publishAt > new Date() ? "SCHEDULED" : "LIVE" })), total, pq)));
}));

adminRouter.get("/:id/recipients", send, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const a = await prisma.announcement.findUnique({ where: { id: req.params.id } });
  if (!a) throw notFound();
  const recs = await prisma.announcementRecipient.findMany({ where: { announcementId: a.id }, take: 500 });
  const users = await prisma.user.findMany({ where: { id: { in: recs.map((r) => r.userId) } }, select: { id: true, fullName: true, loginId: true, role: { select: { name: true } } } });
  const um = new Map(users.map((u) => [u.id, u]));
  res.json(plain(recs.map((r) => ({ name: um.get(r.userId)?.fullName ?? um.get(r.userId)?.loginId, role: um.get(r.userId)?.role.name, readAt: r.readAt, completedAt: r.completedAt, state: stateOf(a, r) }))));
}));

adminRouter.post("/:id/close", send, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const r = await prisma.announcement.updateMany({ where: { id: req.params.id, closedAt: null }, data: { closedAt: new Date() } });
  if (!r.count) throw badRequest("Already closed or not found");
  await audit(req, { action: "announcement.close", entity: "Announcement", entityId: req.params.id });
  res.json({ ok: true });
}));

adminRouter.post("/run-reminders", send, asyncHandler(async (_req, res) => res.json(await runReminders())));
