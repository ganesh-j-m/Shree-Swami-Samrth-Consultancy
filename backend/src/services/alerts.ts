import { prisma } from "../lib/prisma";
import { notifyUsers, NotificationType } from "./notify";

/** Notifies registered students about scholarships whose deadline is close and who have not applied yet.
 *  Idempotent: a student is alerted at most once per scholarship per 48 hours, so running it daily (scheduler) or
 *  by hand never spams. */
export async function sendDeadlineAlerts(withinDays = 7) {
  const now = new Date();
  const scholarships = await prisma.scholarship.findMany({
    where: { deletedAt: null, status: "ACTIVE", deadline: { gte: now, lte: new Date(now.getTime() + withinDays * 864e5) } },
  });
  let sent = 0;
  for (const s of scholarships) {
    const students = await prisma.student.findMany({
      where: { status: "REGISTERED", deletedAt: null, user: { isActive: true }, applications: { none: { scholarshipId: s.id } } },
      select: { userId: true },
    });
    const recent = await prisma.notification.findMany({
      where: { type: NotificationType.DEADLINE_ALERT, channel: "IN_APP", createdAt: { gte: new Date(now.getTime() - 48 * 3600e3) }, data: { path: ["scholarshipId"], equals: s.id } },
      select: { userId: true },
    });
    const skip = new Set(recent.map((r) => r.userId));
    const targets = students.map((x) => x.userId).filter((id) => !skip.has(id));
    if (!targets.length) continue;
    const days = Math.max(0, Math.ceil((s.deadline!.getTime() - now.getTime()) / 864e5));
    await notifyUsers(targets, {
      type: NotificationType.DEADLINE_ALERT,
      title: "Scholarship deadline approaching",
      message: `"${s.name}" closes in ${days} day${days === 1 ? "" : "s"} (${s.deadline!.toLocaleDateString("en-IN")}). Apply from your dashboard.`,
      data: { scholarshipId: s.id },
    });
    sent += targets.length;
  }
  return { scholarships: scholarships.length, notificationsSent: sent };
}

export function startScheduler() {
  const run = () => sendDeadlineAlerts().then((r) => console.log("[scheduler] deadline alerts", r)).catch((e) => console.error("[scheduler] failed", e));
  setTimeout(run, 30_000);
  return setInterval(run, 24 * 3600e3);
}
