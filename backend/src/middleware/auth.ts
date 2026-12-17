import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env, isProd } from "../config/env";
import { prisma } from "../lib/prisma";
import { forbidden, HttpError, unauthorized } from "../lib/http";
import type { RoleName } from "../generated/prisma/enums";
import type { PermissionCode } from "../config/permissions";

export const COOKIE_NAME = "sid";

export interface AuthUser {
  id: string;
  loginId: string;
  fullName: string | null;
  role: RoleName;
  permissions: Set<string>;
  collegeScope: number[];
  studentId: string | null;
  mustChangePassword: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signSession(userId: string, tokenVersion: number): string {
  return jwt.sign({ sub: userId, tv: tokenVersion }, env.JWT_SECRET, {
    expiresIn: `${env.SESSION_HOURS}h`,
    issuer: "scholarship-consultancy",
  });
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: env.SESSION_HOURS * 3600 * 1000,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: isProd, sameSite: "lax", path: "/" });
}

/** Loads the current user from the HTTP-only session cookie. Re-checks the database on every request so
 *  deactivation, permission changes and password resets take effect immediately. */
/** Short-lived cache so a burst of clicks does not re-run the 3-table user lookup each time (5 s; cleared on logout/disable via tokenVersion). */
const userCache = new Map<string, { exp: number; user: AuthUser }>();
export const clearUserCache = () => userCache.clear();

export async function loadUser(req: Request): Promise<AuthUser | null> {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return null;
  const hit = userCache.get(token);
  if (hit && hit.exp > Date.now()) return hit.user;
  const u = await loadUserUncached(token);
  if (u) { if (userCache.size > 500) userCache.clear(); userCache.set(token, { exp: Date.now() + 5000, user: u }); }
  return u;
}

async function loadUserUncached(token: string): Promise<AuthUser | null> {
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { issuer: "scholarship-consultancy" }) as jwt.JwtPayload;
  } catch {
    return null;
  }
  const user = await prisma.user.findFirst({
    where: { id: String(payload.sub), deletedAt: null },
    include: { role: true, permissions: { include: { permission: true } }, student: { select: { id: true, deletedAt: true } } },
  });
  if (!user || !user.isActive || user.tokenVersion !== payload.tv) return null;
  if (user.role.name === "STUDENT" && (!user.student || user.student.deletedAt)) return null;
  return {
    id: user.id,
    loginId: user.loginId,
    fullName: user.fullName,
    role: user.role.name,
    permissions: new Set(user.permissions.map((p) => p.permission.code)),
    collegeScope: user.collegeScope ?? [],
    studentId: user.student?.id ?? null,
    mustChangePassword: user.mustChangePassword,
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const user = await loadUser(req);
    if (!user) return next(unauthorized());
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

/** Blocks everything except password change / logout / me while a temporary password is in place. */
export function enforcePasswordChange(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.mustChangePassword) {
    return next(new HttpError(403, "Please change your temporary password to continue", "PASSWORD_CHANGE_REQUIRED"));
  }
  next();
}

export const requireRole =
  (...roles: RoleName[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };

export const requireStaff = requireRole("SUPER_ADMIN", "ADMIN");
export const requireSuperAdmin = requireRole("SUPER_ADMIN");
export const requireStudent = requireRole("STUDENT");

export const hasPermission = (u: AuthUser, code: PermissionCode) => u.role === "SUPER_ADMIN" || (u.role === "ADMIN" && u.permissions.has(code));

/** Server-side permission check. Super Admin passes; Admin needs ANY of the listed permissions. */
export const requirePermission =
  (...codes: PermissionCode[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!codes.some((c) => hasPermission(req.user!, c))) return next(forbidden());
    next();
  };

/** Prisma `where` fragment restricting Student rows to the admin's college scope (no-op for Super Admin / unscoped admins). */
export function studentScope(u: AuthUser) {
  if (u.role === "SUPER_ADMIN" || u.collegeScope.length === 0) return {};
  return { profile: { is: { collegeId: { in: u.collegeScope } } } };
}

export async function assertStudentAccess(u: AuthUser, studentId: string) {
  const s = await prisma.student.findFirst({ where: { id: studentId, deletedAt: null, ...studentScope(u) }, select: { id: true } });
  if (!s) throw forbidden("Student not found or outside your access scope");
}
