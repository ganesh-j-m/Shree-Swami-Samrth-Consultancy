
import type { NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import { env } from "../config/env";
import { HttpError } from "../lib/http";

const FRONTEND_ORIGIN = env.FRONTEND_URL.replace(/\/$/, "");

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Security headers
 */
export const securityHeaders = helmet({
  crossOriginResourcePolicy: {
    policy: "same-site",
  },
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      "default-src": ["'none'"],
      "frame-ancestors": ["'none'"],
    },
  },
});

/**
 * CORS configuration
 */
export const corsMiddleware = cors({
  origin: FRONTEND_ORIGIN,
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "X-Requested-With",
  ],
  optionsSuccessStatus: 204,
});

/**
 * CSRF protection for cookie-authenticated APIs.
 */
export function csrfGuard(
  req: Request,
  _res: Response,
  next: NextFunction
) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const requestedWith = req.headers["x-requested-with"];

  if (requestedWith !== "XMLHttpRequest") {
    return next(
      new HttpError(403, "Missing CSRF header", "CSRF")
    );
  }

  const origin = req.headers.origin;

  if (origin && origin !== FRONTEND_ORIGIN) {
    return next(
      new HttpError(403, "Origin not allowed", "CSRF")
    );
  }

  return next();
}

/**
 * Reusable rate limiter.
 */
const createLimiter = (
  windowMin: number,
  max: number,
  message: string
) =>
  rateLimit({
    windowMs: windowMin * 60 * 1000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,

    message: {
      error: message,
      code: "RATE_LIMITED",
    },

    // Avoid counting successful preflight requests.
    skip: (req) => req.method === "OPTIONS",

    // Use the default IP key generator and store.
    // Configure a shared store separately if deploying
    // multiple backend instances.
  });

/**
 * API rate limits
 */
export const globalLimiter = createLimiter(
  15,
  600,
  "Too many requests, please slow down."
);

export const loginLimiter = createLimiter(
  15,
  15,
  "Too many login attempts. Try again in a few minutes."
);

export const registerLimiter = createLimiter(
  60,
  20,
  "Too many registrations from this network. Try again later."
);

export const publicFormLimiter = createLimiter(
  15,
  10,
  "Too many submissions. Try again later."
);

export const verifyLimiter = createLimiter(
  10,
  40,
  "Too many verification attempts. Try again later."
);

export const uploadLimiter = createLimiter(
  15,
  60,
  "Too many uploads. Try again later."
);

export const passwordResetLimiter = createLimiter(
  60,
  8,
  "Too many reset requests. Try again later."
);
