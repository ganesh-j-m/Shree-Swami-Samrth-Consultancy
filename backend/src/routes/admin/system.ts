import { Router } from "express";
import { z } from "zod";
import { env, razorpayConfigured, smsConfigured, smtpConfigured } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, forbidden, idParam, notFound, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { audit } from "../../lib/audit";
import { uploadSingle, validateUpload } from "../../lib/files";
import { storage } from "../../lib/storage";
import { assertStudentAccess, requirePermission, requireSuperAdmin, studentScope } from "../../middleware/auth";
import { getSetting, SETTING_KEYS, setSetting, settingSchemas, type SettingKey } from "../../services/settings";
import { notifyStudent, NotificationType } from "../../services/notify";

// ───────────────────────── System settings (Super Admin) ─────────────────────────
export const settings = Router();
settings.use(requireSuperAdmin);

settings.get(
  "/",
  asyncHandler(async (_req, res) => {
    const entries = await Promise.all(SETTING_KEYS.map(async (k) => [k, await getSetting(k)] as const));
    res.json({
      settings: Object.fromEntries(entries),
      // Secrets are never exposed or editable here — they live in environment variables only.
      system: { paymentMode: env.PAYMENT_MODE, razorpayConfigured, webhookConfigured: Boolean(env.RAZORPAY_WEBHOOK_SECRET), smtpConfigured, smsProvider: env.SMS_PROVIDER, smsConfigured, storageDriver: env.STORAGE_DRIVER, nodeEnv: env.NODE_ENV, sessionHours: env.SESSION_HOURS },
    });
  })
);

settings.put(
  "/:key",
  validate({ params: z.object({ key: z.enum(SETTING_KEYS as [SettingKey, ...SettingKey[]]) }) }),
  asyncHandler(async (req, res) => {
    const key = req.params.key as SettingKey;
    const saved = await setSetting(key, req.body, req.user!.id);
    await audit(req, { action: "settings.update", entity: "SystemSettings", entityId: key });
    res.json({ key, value: saved });
  })
);

settings.post(
  "/logo",
  uploadSingle,
  asyncHandler(async (req, res) => {
    const { mime } = validateUpload(req.file, { imageOnly: true });
    await storage.put("branding/logo", req.file!.buffer, mime);
    await audit(req, { action: "settings.logo", entity: "SystemSettings", entityId: "logo" });
    res.json({ ok: true });
  })
);

settings.post(
  "/founder-photo",
  uploadSingle,
  asyncHandler(async (req, res) => {
    const { mime } = validateUpload(req.file, { imageOnly: true });
    await storage.put("branding/founder", req.file!.buffer, mime);
    await audit(req, { action: "settings.founder-photo", entity: "SystemSettings", entityId: "founder-photo" });
    res.json({ ok: true });
  })
);

// ───────────────────────── Support tickets ─────────────────────────
export const tickets = Router();
tickets.use(requirePermission("tickets.manage"));

tickets.get(
  "/",
  validate({ query: pageQuery.extend({ status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where = { ...(q.status ? { status: q.status } : {}), student: { deletedAt: null, ...studentScope(req.user!) } };
    const [items, total] = await Promise.all([
      prisma.supportTicket.findMany({ where, orderBy: { updatedAt: "desc" }, ...pageArgs(q), include: { student: { select: { id: true, registrationId: true, profile: { select: { fullName: true } } } }, _count: { select: { messages: true } } } }),
      prisma.supportTicket.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

tickets.get(
  "/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const t = await prisma.supportTicket.findUnique({ where: { id: req.params.id }, include: { messages: { orderBy: { createdAt: "asc" } }, student: { select: { id: true, registrationId: true, profile: { select: { fullName: true, mobile: true } } } } } });
    if (!t) throw notFound();
    await assertStudentAccess(req.user!, t.studentId);
    res.json(plain(t));
  })
);

tickets.post(
  "/:id/messages",
  validate({ params: idParam, body: z.object({ message: z.string().trim().min(1).max(2000) }) }),
  asyncHandler(async (req, res) => {
    const t = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
    if (!t) throw notFound();
    await assertStudentAccess(req.user!, t.studentId);
    if (t.status === "CLOSED") throw forbidden("Ticket is closed");
    await prisma.supportTicket.update({ where: { id: t.id }, data: { status: "IN_PROGRESS", messages: { create: { authorId: req.user!.id, authorRole: req.user!.role, message: req.body.message } } } });
    await audit(req, { action: "ticket.reply", entity: "SupportTicket", entityId: t.id });
    await notifyStudent(t.studentId, { type: NotificationType.TICKET_REPLY, title: "Reply to your support request", message: `We replied to "${t.subject}". Open Support to read it.`, data: { ticketId: t.id } });
    res.status(201).json({ ok: true });
  })
);

tickets.patch(
  "/:id",
  validate({ params: idParam, body: z.object({ status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]) }) }),
  asyncHandler(async (req, res) => {
    const t = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
    if (!t) throw notFound();
    await assertStudentAccess(req.user!, t.studentId);
    await prisma.supportTicket.update({ where: { id: t.id }, data: { status: req.body.status } });
    await audit(req, { action: "ticket.status", entity: "SupportTicket", entityId: t.id, details: { status: req.body.status } });
    res.json({ ok: true });
  })
);

// ───────────────────────── Website content ─────────────────────────
export const content = Router();
content.use(requirePermission("content.manage"));

content.get(
  "/story-candidates",
  asyncHandler(async (_req, res) => {
    // Verified awards whose student has consented and that do not yet have a story.
    const awards = await prisma.scholarshipAward.findMany({
      where: { verificationStatus: "APPROVED", application: { student: { storyConsent: true, deletedAt: null } } },
      include: { application: { include: { scholarship: { select: { name: true } }, student: { select: { photoConsent: true, profile: { select: { fullName: true, college: { select: { name: true } } } } } } } } },
      orderBy: { approvedAt: "desc" },
      take: 100,
    });
    const existing = new Set((await prisma.successStory.findMany({ select: { awardId: true } })).map((s) => s.awardId));
    res.json(plain(awards.filter((a) => !existing.has(a.id))));
  })
);

content.get("/stories", asyncHandler(async (_req, res) => res.json(plain(await prisma.successStory.findMany({ orderBy: { createdAt: "desc" }, take: 100 })))));

content.post(
  "/stories",
  validate({ body: z.object({ awardId: z.string(), story: z.string().trim().min(20).max(1500), isPublished: z.boolean().default(false) }) }),
  asyncHandler(async (req, res) => {
    const award = await prisma.scholarshipAward.findUnique({ where: { id: req.body.awardId }, include: { application: { include: { student: true } } } });
    if (!award || award.verificationStatus !== "APPROVED") throw badRequest("Only verified awards can become success stories");
    if (!award.application.student.storyConsent) throw badRequest("The student has not consented to being featured");
    const s = await prisma.successStory.create({ data: { ...req.body, isDemo: award.isDemo } });
    await audit(req, { action: "story.create", entity: "SuccessStory", entityId: s.id });
    res.status(201).json(plain(s));
  })
);

content.patch(
  "/stories/:id",
  validate({ params: idParam, body: z.object({ story: z.string().trim().min(20).max(1500).optional(), isPublished: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => {
    const s = await prisma.successStory.update({ where: { id: req.params.id }, data: req.body });
    await audit(req, { action: "story.update", entity: "SuccessStory", entityId: s.id, details: req.body });
    res.json(plain(s));
  })
);

content.get("/testimonials", asyncHandler(async (_req, res) => res.json(plain(await prisma.testimonial.findMany({ orderBy: { createdAt: "desc" }, take: 100 })))));

content.post(
  "/testimonials",
  validate({ body: z.object({ name: z.string().trim().min(2).max(100), role: z.string().trim().max(120).optional(), content: z.string().trim().min(10).max(800), isPublished: z.boolean().default(false) }) }),
  asyncHandler(async (req, res) => {
    const t = await prisma.testimonial.create({ data: req.body });
    await audit(req, { action: "testimonial.create", entity: "Testimonial", entityId: t.id });
    res.status(201).json(plain(t));
  })
);

content.patch(
  "/testimonials/:id",
  validate({ params: idParam, body: z.object({ name: z.string().trim().min(2).max(100).optional(), role: z.string().trim().max(120).optional(), content: z.string().trim().min(10).max(800).optional(), isPublished: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => res.json(plain(await prisma.testimonial.update({ where: { id: req.params.id }, data: req.body }))))
);

content.delete(
  "/testimonials/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    await prisma.testimonial.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);

content.get(
  "/messages",
  validate({ query: pageQuery.extend({ handled: z.enum(["true", "false"]).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where = q.handled ? { handled: q.handled === "true" } : {};
    const [items, total] = await Promise.all([prisma.contactMessage.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q) }), prisma.contactMessage.count({ where })]);
    res.json(plain(paged(items, total, q)));
  })
);

content.patch(
  "/messages/:id",
  validate({ params: idParam, body: z.object({ handled: z.boolean() }) }),
  asyncHandler(async (req, res) => res.json(await prisma.contactMessage.update({ where: { id: req.params.id }, data: { handled: req.body.handled } })))
);
