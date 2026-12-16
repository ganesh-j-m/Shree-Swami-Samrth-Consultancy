import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z, ZodTypeAny } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown
  ) {
    super(message);
  }
}

export const badRequest = (m: string, details?: unknown) => new HttpError(400, m, "BAD_REQUEST", details);
export const unauthorized = (m = "Authentication required") => new HttpError(401, m, "UNAUTHENTICATED");
export const forbidden = (m = "You do not have permission to do this") => new HttpError(403, m, "FORBIDDEN");
export const notFound = (m = "Not found") => new HttpError(404, m, "NOT_FOUND");
export const conflict = (m: string, code = "CONFLICT") => new HttpError(409, m, code);

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

type Schemas = { body?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny };

/** Validate and replace req.body / req.query / req.params with the parsed (and coerced) values. */
export const validate =
  (schemas: Schemas): RequestHandler =>
  (req, _res, next) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body ?? {});
      if (schemas.query) (req as any).validatedQuery = schemas.query.parse(req.query);
      if (schemas.params) req.params = schemas.params.parse(req.params) as any;
      next();
    } catch (e) {
      next(e);
    }
  };

export const vq = <T = any>(req: Request): T => ((req as any).validatedQuery ?? req.query) as T;

export const idParam = z.object({ id: z.string().min(1).max(64) });

export const emptyToUndef = (v: unknown) => (v === "" || v === null ? undefined : v);
