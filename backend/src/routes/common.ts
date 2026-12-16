import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { asyncHandler, forbidden, idParam, notFound, validate, vq } from "../lib/http";
import { pageArgs, pageQuery, paged } from "../lib/pagination";
import { storage } from "../lib/storage";
import { assertStudentAccess, authenticate, hasPermission } from "../middleware/auth";
import { addSseClient } from "../services/notify";

const router = Router();
router.use(authenticate);

// ─────────── Notifications (in-app) ───────────

router.get(
  "/notifications",
  validate({ query: pageQuery.extend({ unread: z.coerce.boolean().optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where = { userId: req.user!.id, channel: "IN_APP" as const, ...(q.unread ? { readAt: null } : {}) };
    const [items, total, unread] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, ...pageArgs(q), select: { id: true, type: true, title: true, message: true, readAt: true, createdAt: true, data: true } }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId: req.user!.id, channel: "IN_APP", readAt: null } }),
    ]);
    res.json({ ...paged(items, total, q), unread });
  })
);

router.post(
  "/notifications/read-all",
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({ where: { userId: req.user!.id, channel: "IN_APP", readAt: null }, data: { readAt: new Date() } });
    res.json({ ok: true });
  })
);

router.post(
  "/notifications/:id/read",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({ where: { id: req.params.id, userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
    res.json({ ok: true });
  })
);

/** Server-Sent Events: pushes new notifications to the browser the moment they are created. */
router.get("/notifications/stream", (req, res) => {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write("retry: 5000\n\n");
  addSseClient(req.user!.id, res);
  const beat = setInterval(() => res.write(": ping\n\n"), 25_000);
  res.on("close", () => clearInterval(beat));
});

// ─────────── Private document download ───────────

router.get(
  "/documents/:id/file",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const doc = await prisma.uploadedDocument.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!doc) throw notFound();
    const u = req.user!;
    if (u.role === "STUDENT") {
      if (doc.studentId !== u.studentId) throw forbidden();
    } else {
      if (!hasPermission(u, "students.view")) throw forbidden();
      await assertStudentAccess(u, doc.studentId);
    }
    const data = await storage.get(doc.storageKey);
    res.setHeader("Content-Type", doc.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${doc.originalName.replace(/"/g, "")}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(data);
  })
);

export default router;
