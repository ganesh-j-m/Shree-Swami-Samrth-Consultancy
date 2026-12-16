
import express from "express";
import cookieParser from "cookie-parser";

import { env } from "./config/env";
import { prisma } from "./lib/prisma";

import {
  corsMiddleware,
  csrfGuard,
  globalLimiter,
  securityHeaders,
} from "./middleware/security";

import {
  errorHandler,
  notFoundHandler,
} from "./middleware/error";

import webhooks from "./routes/webhooks";
import auth from "./routes/auth";
import publicRoutes from "./routes/public";
import common from "./routes/common";
import student from "./routes/student";
import admin from "./routes/admin";

export function createApp() {
  const app = express();

  // Basic security
  app.disable("x-powered-by");

  // Enable only when running behind a trusted proxy.
  if (env.TRUST_PROXY) {
    app.set("trust proxy", 1);
  }

  // Security middleware
  app.use(securityHeaders);
  app.use(corsMiddleware);

  // Webhooks require raw request bodies.
  // Keep them before express.json() and CSRF middleware.
  app.use("/api/webhooks", webhooks);

  // Request parsing
  app.use(
    express.json({
      limit: "100kb",
    })
  );

  app.use(cookieParser());

  // Health check - no authentication required.
  // Database connectivity is checked for monitoring.
  app.get("/api/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;

      res.status(200).json({
        status: "ok",
        time: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: "database_unavailable",
      });
    }
  });

  // Rate limiting for API routes.
  app.use("/api", globalLimiter);

  // CSRF protection
  app.use("/api", csrfGuard);

  // Public routes
  app.use("/api/public", publicRoutes);

  // Authentication routes
  app.use("/api/auth", auth);

  // Shared routes
  app.use("/api", common);

  // Student portal
  app.use("/api/student", student);

  // Admin portal
  app.use("/api/admin", admin);

  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
