import { env } from "./config/env";
import { createApp } from "./app";
import { prisma } from "./lib/prisma";
import { startScheduler } from "./services/alerts";
import { runReminders } from "./services/announcements";

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT}  (env=${env.NODE_ENV}, payments=${env.PAYMENT_MODE}, storage=${env.STORAGE_DRIVER})`);
  if (env.PAYMENT_MODE === "mock") console.log("⚠  PAYMENT_MODE=mock — payments use the built-in test gateway. Never use this in production.");
});

// Remote databases (Neon) go to sleep when idle and the first query after that is slow. A tiny ping every 4 minutes keeps it awake.
// Automatic reminders for action-required announcements (in-process; also callable via POST /api/admin/announcements/run-reminders).
const reminderTimer = setInterval(() => { runReminders().catch((e) => console.error("reminder job failed", e)); }, 60 * 60_000);
setTimeout(() => { runReminders().catch(() => {}); }, 30_000);
const keepAlive = setInterval(() => { prisma.$queryRaw`SELECT 1`.catch(() => {}); }, 4 * 60_000);
keepAlive.unref();
prisma.$queryRaw`SELECT 1`.catch(() => {}); // warm the connection at start-up

const timer = env.ENABLE_SCHEDULER ? startScheduler() : null;

async function shutdown(signal: string) {
  console.log(`${signal} received, shutting down…`);
  if (timer) clearInterval(timer);
  clearInterval(reminderTimer);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
