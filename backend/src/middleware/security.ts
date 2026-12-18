import type { NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { env } from "../config/env";
import { HttpError } from "../lib/http";

const apiHeaders = helmet({
  crossOriginResourcePolicy: { policy: "same-site" },
  contentSecurityPolicy: { useDefaults: true, directives: { "default-src": ["'none'"], "frame-ancestors": ["'none'"] } },
});

// Headers for the web app itself when it is served by this server (single-port mode): scripts/styles/fonts only from our own origin.
const pageHeaders = helmet({
  crossOriginResourcePolicy: { policy: "same-site" },
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      "default-src": ["'self'"],
      "img-src": ["'self'", "data:", "blob:"],
      "style-src": ["'self'", "'unsafe-inline'"],
      "script-src": ["'self'", "https://checkout.razorpay.com"],
      "frame-src": ["https://api.razorpay.com", "https://checkout.razorpay.com"],
      "connect-src": ["'self'", "https://lumberjack.razorpay.com"],
      "frame-ancestors": ["'none'"],
      "upgrade-insecure-requests": null,
    },
  },
});

export const securityHeaders = (req: Request, res: Response, next: NextFunction) => (req.path.startsWith("/api") ? apiHeaders : pageHeaders)(req, res, next);

export const corsMiddleware = cors({
  origin: env.FRONTEND_URL.replace(/\/$/, ""),
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  allowedHeaders: ["Content-Type", "X-Requested-With"],
});

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence for cookie-authenticated APIs (defence in depth on top of SameSite=Lax):
 *  1. state-changing requests must carry a custom header — browsers will not add it cross-site without a CORS preflight,
 *     and our CORS policy only allows the configured frontend origin;
 *  2. if an Origin header is present it must match the frontend origin.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) return next();
  if (req.headers["x-requested-with"] !== "XMLHttpRequest") {
    return next(new HttpError(403, "Missing CSRF header", "CSRF"));
  }
  const origin = req.headers.origin;
  if (origin && origin !== env.FRONTEND_URL.replace(/\/$/, "")) {
    return next(new HttpError(403, "Origin not allowed", "CSRF"));
  }
  next();
}

const limiter = (windowMin: number, max: number, message: string) =>
  rateLimit({
    windowMs: windowMin * 60 * 1000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: message, code: "RATE_LIMITED" },
  });

export const globalLimiter = limiter(15, 600, "Too many requests, please slow down.");
export const loginLimiter = limiter(15, 15, "Too many login attempts. Try again in a few minutes.");
export const registerLimiter = limiter(60, 20, "Too many registrations from this network. Try again later.");
export const publicFormLimiter = limiter(15, 10, "Too many submissions. Try again later.");
export const verifyLimiter = limiter(10, 40, "Too many verification attempts. Try again later.");
export const slotUploadLimiter = limiter(80, 60, "Too many uploads. Try again later.");
export const uploadLimiter = limiter(15, 60, "Too many uploads. Try again later.");
export const passwordResetLimiter = limiter(60, 8, "Too many reset requests. Try again later.");
