import express from "express";
import cookieParser from "cookie-parser";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { clearMemo } from "./lib/memo";
import { clearUserCache } from "./middleware/auth";
import path from "node:path";
import fs from "node:fs";
import compression from "compression";
import { corsMiddleware, csrfGuard, globalLimiter, securityHeaders } from "./middleware/security";
import { errorHandler, notFoundHandler } from "./middleware/error";
import webhooks from "./routes/webhooks";
import auth from "./routes/auth";
import publicRoutes from "./routes/public";
import common from "./routes/common";
import student from "./routes/student";
import college from "./routes/college";
import { userRouter as announcements } from "./routes/announcements";
import studentFlow from "./routes/student-flow";
import admin from "./routes/admin";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  if (env.TRUST_PROXY) app.set("trust proxy", 1); // set when running behind nginx / a load balancer so rate limits see real client IPs

  // Log slow API calls so a slow machine/database is visible in the terminal.
  app.use("/api", (req, res, next) => {
    const t = process.hrtime.bigint();
    res.on("finish", () => {
      if (req.method !== "GET") { clearUserCache(); clearMemo(); } // any change (disable user, permissions, password) takes effect immediately
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      if (ms > 400) console.warn(`[slow] ${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(0)}ms`);
    });
    next();
  });

  app.use(securityHeaders);
  app.use(corsMiddleware);
  app.use(compression({ filter: (req, res) => !req.path.endsWith("/notifications/stream") && compression.filter(req, res) }));

  // Webhooks need the raw body and carry no cookies, so they sit outside CSRF + JSON parsing.
  app.use("/api/webhooks", webhooks);

  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use("/api", globalLimiter);

  app.get("/api/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: "ok", time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: "database_unavailable" });
    }
  });

  app.use("/api", csrfGuard);
  app.use("/api/public", publicRoutes);
  app.use("/api/auth", auth);
  app.use("/api", common);
  app.use("/api/student/flow", studentFlow);
  app.use("/api/student", student);
  app.use("/api/admin", admin);
  app.use("/api/college", college);
  app.use("/api/announcements", announcements);

  // Single-port mode: if the frontend has been built (frontend/dist), serve it from here — much faster than the Vite dev server.
  const dist = path.resolve(__dirname, "../../frontend/dist");
  if (fs.existsSync(path.join(dist, "index.html"))) {
    app.use(express.static(dist, { index: false, maxAge: "1y", immutable: true, setHeaders: (res, f) => { if (f.endsWith(".html")) res.setHeader("Cache-Control", "no-cache"); } }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html"), { headers: { "Cache-Control": "no-cache" } }));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
