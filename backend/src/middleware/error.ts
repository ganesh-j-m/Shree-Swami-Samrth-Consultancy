import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import multer from "multer";
import { HttpError } from "../lib/http";
import { Prisma } from "../lib/prisma";
import { isProd } from "../config/env";

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: "Route not found", code: "NOT_FOUND" });
}

/** Central error handler. Never leaks stack traces, SQL or internal messages to the client. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: "Validation failed",
      code: "VALIDATION",
      details: err.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
    });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
  }
  if (err instanceof multer.MulterError) {
    const msg = err.code === "LIMIT_FILE_SIZE" ? "File is too large (max 5 MB)" : "Invalid file upload";
    return res.status(400).json({ error: msg, code: "UPLOAD" });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target = (err.meta?.target as string[] | string | undefined) ?? "";
      const t = Array.isArray(target) ? target.join(",") : String(target);
      return res.status(409).json({ error: `A record with the same ${t || "value"} already exists`, code: "DUPLICATE" });
    }
    if (err.code === "P2025") return res.status(404).json({ error: "Record not found", code: "NOT_FOUND" });
    if (err.code === "P2003") return res.status(409).json({ error: "This record is referenced by other data", code: "IN_USE" });
  }
  if ((err as any)?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Malformed JSON body", code: "BAD_REQUEST" });
  }
  if ((err as any)?.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large", code: "TOO_LARGE" });
  }
  console.error(`[error] ${req.method} ${req.originalUrl}`, isProd ? (err as Error)?.message : err);
  res.status(500).json({ error: "Something went wrong on our side. Please try again.", code: "INTERNAL" });
}
