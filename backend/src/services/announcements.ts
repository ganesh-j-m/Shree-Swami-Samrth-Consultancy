import { z } from "zod";
import { prisma } from "../lib/prisma";
import { badRequest } from "../lib/http";
import { notifyUsers, NotificationType } from "./notify";

export const audienceSchema = z.object({
  allColleges: z.boolean().optional(),
  collegeIds: z.array(z.number().int()).max(500).optional(), // staff of these colleges
  allStudents: z.boolean().optional(),
  studentIds: z.array(z.string().min(10).max(60)).max(2000).optional(),
  studentCollegeIds: z.array(z.number().int()).max(500).optional(), // every registered student of these colleges
  categories: z.array(z.string().min(2).max(40)).max(20).optional(), // scholarship categories (students who applied to / received one)
});
export type Audience = z.infer<typeof audienceSchema>;

/** Resolves an audience to the user ids that will receive it (server-side; the client never supplies user ids). */
export async function resolveAudience(a: Audience): Promise<{ collegeUsers: string[]; studentUsers: string[] }> {
  const collegeUsers = new Set<string>(), studentUsers = new Set<string>();
  if (a.allColleges || a.collegeIds?.length) {
    const us = await prisma.user.findMany({ where: { isActive: true, deletedAt: null, role: { name: "COLLEGE" }, ...(a.allColleges ? {} : { OR: a.collegeIds!.map((id) => ({ collegeScope: { has: id } })) }) }, select: { id: true } });
    us.forEach((u) => collegeUsers.add(u.id));
  }
  const stu = async (where: object) => (await prisma.student.findMany({ where: { deletedAt: null, user: { isActive: true }, ...where }, select: { userId: true } })).forEach((s) => studentUsers.add(s.userId));
  if (a.allStudents) await stu({});
  if (a.studentIds?.length) await stu({ id: { in: a.studentIds } });
  if (a.studentCollegeIds?.length) await stu({ profile: { is: { collegeId: { in: a.studentCollegeIds } } } });
  if (a.categories?.length) {
    const viaReceipts = (await prisma.scholarshipReceipt.findMany({ where: { studentId: { not: null }, OR: a.categories.map((c) => ({ category: { equals: c, mode: "insensitive" as const } })) }, select: { studentId: true } })).map((r) => r.studentId!);
    await stu({ OR: [{ applications: { some: { scholarship: { category: { in: a.categories as any } } } } }, { id: { in: viaReceipts } }] });
  }
  return { collegeUsers: [...collegeUsers], studentUsers: [...studentUsers] };
}

export async function createAnnouncement(adminId: string, i: { title: string; message: string; priority: string; publishAt?: Date; deadline?: Date | null; actionLink?: string | null; requiresAction: boolean; audience: Audience }) {
  const { collegeUsers, studentUsers } = await resolveAudience(i.audience);
  const ids = [...new Set([...collegeUsers, ...studentUsers])];
  if (!ids.length) throw badRequest("No active recipients match this audience");
  const publishAt = i.publishAt ?? new Date();
  if (i.deadline && i.deadline <= publishAt) throw badRequest("Deadline must be after the publish date");
  const a = await prisma.announcement.create({
    data: { title: i.title, message: i.message, priority: i.priority, publishAt, deadline: i.deadline ?? null, actionLink: i.actionLink ?? null, requiresAction: i.requiresAction, audience: i.audience as any, createdById: adminId, recipients: { create: ids.map((userId) => ({ userId })) } },
  });
  if (publishAt <= new Date()) await sendInitial(a.id);
  return { id: a.id, recipients: ids.length, colleges: collegeUsers.length, students: studentUsers.length };
}

async function sendInitial(announcementId: string) {
  const a = await prisma.announcement.findUnique({ where: { id: announcementId } });
  if (!a) return;
  const recs = await prisma.announcementRecipient.findMany({ where: { announcementId, lastRemindedAt: null }, select: { userId: true } });
  if (!recs.length) return;
  await notifyUsers(recs.map((r) => r.userId), { type: NotificationType.ANNOUNCEMENT, title: `${a.priority === "URGENT" || a.priority === "HIGH" ? "Important: " : ""}${a.title}`, message: a.message.slice(0, 280), data: { announcementId: a.id } }, { skipExternal: a.priority === "LOW" || a.priority === "NORMAL" ? false : false });
  await prisma.announcementRecipient.updateMany({ where: { announcementId, lastRemindedAt: null }, data: { lastRemindedAt: new Date() } });
}

export type RecipientState = "UNREAD" | "READ" | "PENDING" | "COMPLETED" | "OVERDUE" | "CLOSED";
export function stateOf(a: { requiresAction: boolean; deadline: Date | null; closedAt: Date | null }, r: { readAt: Date | null; completedAt: Date | null }, now = new Date()): RecipientState {
  if (r.completedAt) return "COMPLETED";
  if (a.closedAt) return "CLOSED";
  if (a.requiresAction) return a.deadline && a.deadline < now ? "OVERDUE" : "PENDING";
  return r.readAt ? "READ" : "UNREAD";
}

/**
 * Automatic reminders. Sends (1) the initial notice for scheduled announcements that just went live, and
 * (2) a reminder at most once per 24 h to people who still owe an action when the deadline is within 48 h or has passed.
 */
export async function runReminders(): Promise<{ initial: number; reminded: number }> {
  const now = new Date();
  const due = await prisma.announcement.findMany({ where: { publishAt: { lte: now }, closedAt: null, recipients: { some: { lastRemindedAt: null } } }, select: { id: true } });
  for (const d of due) await sendInitial(d.id);
  const soon = new Date(now.getTime() + 48 * 3600_000), dayAgo = new Date(now.getTime() - 24 * 3600_000);
  const open = await prisma.announcement.findMany({ where: { requiresAction: true, closedAt: null, publishAt: { lte: now }, deadline: { not: null, lte: soon } }, select: { id: true, title: true, deadline: true, actionLink: true } });
  let reminded = 0;
  for (const a of open) {
    const recs = await prisma.announcementRecipient.findMany({ where: { announcementId: a.id, completedAt: null, OR: [{ lastRemindedAt: null }, { lastRemindedAt: { lt: dayAgo } }] }, select: { id: true, userId: true } });
    if (!recs.length) continue;
    const overdue = a.deadline! < now;
    await notifyUsers(recs.map((r) => r.userId), { type: NotificationType.DEADLINE_ALERT, title: overdue ? `OVERDUE: ${a.title}` : `Reminder: ${a.title}`, message: overdue ? "The deadline has passed and your action is still pending. Please complete it now." : `Action needed before ${a.deadline!.toLocaleString("en-IN")}.`, data: { announcementId: a.id } });
    await prisma.announcementRecipient.updateMany({ where: { id: { in: recs.map((r) => r.id) } }, data: { lastRemindedAt: now } });
    reminded += recs.length;
  }
  return { initial: due.length, reminded };
}
