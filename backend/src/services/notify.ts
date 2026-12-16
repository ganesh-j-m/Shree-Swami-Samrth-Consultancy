import type { Response } from "express";
import { prisma, Prisma } from "../lib/prisma";
import { getSetting } from "./settings";
import { ChannelNotConfigured, sendEmail, sendSms, sendWhatsApp } from "./messaging";

export const NotificationType = {
  REGISTRATION_SUCCESS: "REGISTRATION_SUCCESS",
  PAYMENT_SUCCESS: "PAYMENT_SUCCESS",
  PAYMENT_FAILED: "PAYMENT_FAILED",
  PAYMENT_REFUNDED: "PAYMENT_REFUNDED",
  CERTIFICATE_READY: "CERTIFICATE_READY",
  NEW_SCHOLARSHIP: "NEW_SCHOLARSHIP",
  DEADLINE_ALERT: "DEADLINE_ALERT",
  APPLICATION_UPDATE: "APPLICATION_UPDATE",
  APPLICATION_APPROVED: "APPLICATION_APPROVED",
  APPLICATION_REJECTED: "APPLICATION_REJECTED",
  SCHOLARSHIP_AWARDED: "SCHOLARSHIP_AWARDED",
  SCHOLARSHIP_PAYMENT_RECEIVED: "SCHOLARSHIP_PAYMENT_RECEIVED",
  DOCUMENTS_REQUIRED: "DOCUMENTS_REQUIRED",
  AWARD_VERIFICATION: "AWARD_VERIFICATION",
  TICKET_REPLY: "TICKET_REPLY",
  ANNOUNCEMENT: "ANNOUNCEMENT",
} as const;
export type NotificationTypeName = (typeof NotificationType)[keyof typeof NotificationType];

// ── Real-time delivery (Server-Sent Events). One process keeps its own connections; behind several instances
//    put a pub/sub (e.g. Redis) in front of `publish`. In-app notifications are always persisted regardless. ──
const clients = new Map<string, Set<Response>>();

export function addSseClient(userId: string, res: Response) {
  if (!clients.has(userId)) clients.set(userId, new Set());
  clients.get(userId)!.add(res);
  res.on("close", () => {
    clients.get(userId)?.delete(res);
    if (!clients.get(userId)?.size) clients.delete(userId);
  });
}

function publish(userId: string, payload: unknown) {
  for (const res of clients.get(userId) ?? []) res.write(`event: notification\ndata: ${JSON.stringify(payload)}\n\n`);
}

type Payload = { type: NotificationTypeName; title: string; message: string; data?: Prisma.InputJsonValue };

export async function notifyUsers(userIds: string[], p: Payload, opts: { skipExternal?: boolean } = {}) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return { count: 0 };
  const [users, prefs] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, email: true, mobile: true, fullName: true } }),
    getSetting("notifications"),
  ]);
  const consultancy = await getSetting("consultancy");

  // 1) In-app (always)
  await prisma.notification.createMany({
    data: users.map((u) => ({ userId: u.id, type: p.type, title: p.title, message: p.message, data: p.data, channel: "IN_APP" as const, status: "SENT" as const })),
  });
  for (const u of users) publish(u.id, { type: p.type, title: p.title, message: p.message, createdAt: new Date().toISOString() });

  if (opts.skipExternal) return { count: users.length };

  // 2) External channels — every attempt is recorded, including skipped ones.
  const jobs: Array<() => Promise<void>> = [];
  const external = async (
    userId: string,
    channel: "EMAIL" | "SMS" | "WHATSAPP",
    destination: string | null | undefined,
    send: () => Promise<void>
  ) => {
    if (!destination) return;
    const row = await prisma.notification.create({
      data: { userId, type: p.type, title: p.title, message: p.message, data: p.data, channel, status: "PENDING" },
    });
    jobs.push(async () => {
      try {
        await send();
        await prisma.notification.update({ where: { id: row.id }, data: { status: "SENT" } });
      } catch (e) {
        const skipped = e instanceof ChannelNotConfigured;
        await prisma.notification.update({
          where: { id: row.id },
          data: { status: skipped ? "SKIPPED" : "FAILED", error: (e as Error).message.slice(0, 300) },
        });
      }
    });
  };

  const text = `${p.title}\n${p.message}`;
  for (const u of users) {
    if (prefs.emailEnabled) await external(u.id, "EMAIL", u.email, () => sendEmail(u.email!, p.title, p.message, consultancy.name));
    if (prefs.smsEnabled) await external(u.id, "SMS", u.mobile, () => sendSms(u.mobile!, `${consultancy.name}: ${text}`.slice(0, 600)));
    if (prefs.whatsappEnabled) await external(u.id, "WHATSAPP", u.mobile, () => sendWhatsApp(u.mobile!, `*${consultancy.name}*\n${text}`));
  }

  // Deliver in the background with small concurrency; the API response does not wait for third-party providers.
  void (async () => {
    const queue = [...jobs];
    await Promise.all(
      Array.from({ length: Math.min(5, queue.length) }, async () => {
        while (queue.length) await queue.shift()!();
      })
    );
  })().catch((e) => console.error("[notify] background delivery error", e));

  return { count: users.length };
}

export const notifyUser = (userId: string, p: Payload, opts?: { skipExternal?: boolean }) => notifyUsers([userId], p, opts);

/** Notify the user account that belongs to a student. */
export async function notifyStudent(studentId: string, p: Payload) {
  const s = await prisma.student.findUnique({ where: { id: studentId }, select: { userId: true } });
  if (s) await notifyUser(s.userId, p);
}
