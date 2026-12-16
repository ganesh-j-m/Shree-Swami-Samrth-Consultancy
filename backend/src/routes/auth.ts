import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { env, isProd } from "../config/env";
import { prisma } from "../lib/prisma";
import { asyncHandler, HttpError, unauthorized, validate, badRequest } from "../lib/http";
import { randomToken, sha256 } from "../lib/crypto";
import { audit } from "../lib/audit";
import { authenticate, clearSessionCookie, setSessionCookie, signSession, type AuthUser } from "../middleware/auth";
import { loginLimiter, passwordResetLimiter, registerLimiter } from "../middleware/security";
import { BCRYPT_ROUNDS, createStudentAccount, mobileRule, passwordRule } from "../services/students";
import { notifyUser, NotificationType } from "../services/notify";
import { getSetting } from "../services/settings";
import { sendEmail } from "../services/messaging";

const router = Router();
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
// A pre-computed hash so unknown users cost the same time as known ones (prevents account enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_ROUNDS);

async function mePayload(u: AuthUser) {
  const base = {
    id: u.id,
    loginId: u.loginId,
    fullName: u.fullName,
    role: u.role,
    permissions: u.role === "SUPER_ADMIN" ? ["*"] : [...u.permissions],
    collegeScope: u.collegeScope,
    mustChangePassword: u.mustChangePassword,
  };
  if (u.role !== "STUDENT" || !u.studentId) return base;
  const s = await prisma.student.findUnique({ where: { id: u.studentId }, select: { id: true, status: true, registrationId: true } });
  return { ...base, student: s };
}

router.post(
  "/login",
  loginLimiter,
  validate({ body: z.object({ loginId: z.string().trim().min(1).max(120), password: z.string().min(1).max(200) }) }),
  asyncHandler(async (req, res) => {
    const { loginId, password } = req.body as { loginId: string; password: string };
    const user = await prisma.user.findFirst({
      where: { deletedAt: null, OR: [{ loginId: { equals: loginId, mode: "insensitive" } }, { email: { equals: loginId, mode: "insensitive" } }, { mobile: loginId }] },
      include: { role: true },
    });
    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpError(429, "Too many failed attempts. Please try again in a few minutes.", "LOCKED");
    }
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      if (user) {
        const fails = user.failedLogins + 1;
        await prisma.user.update({
          where: { id: user.id },
          data: fails >= MAX_FAILS ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLogins: fails },
        });
        if (user.role.name !== "STUDENT") await audit(req, { action: "auth.login_failed", entity: "User", entityId: user.id }, undefined, user.id);
      }
      throw unauthorized("Invalid login ID or password");
    }
    if (!user.isActive) throw new HttpError(403, "This account is disabled. Please contact the consultancy.", "DISABLED");

    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    setSessionCookie(res, signSession(user.id, user.tokenVersion));
    if (user.role.name !== "STUDENT") await audit(req, { action: "auth.login", entity: "User", entityId: user.id }, undefined, user.id);

    const student = user.role.name === "STUDENT" ? await prisma.student.findUnique({ where: { userId: user.id }, select: { id: true, status: true, registrationId: true } }) : null;
    res.json({
      user: {
        id: user.id,
        loginId: user.loginId,
        fullName: user.fullName,
        role: user.role.name,
        mustChangePassword: user.mustChangePassword,
        student,
      },
    });
  })
);

router.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({ user: await mePayload(req.user!) });
  })
);

router.post(
  "/register",
  registerLimiter,
  validate({
    body: z
      .object({
        fullName: z.string().trim().min(2, "Enter your full name").max(120),
        mobile: mobileRule,
        email: z.string().trim().toLowerCase().email("Enter a valid email"),
        password: passwordRule,
        acceptTerms: z.literal(true, { errorMap: () => ({ message: "Please accept the terms to continue" }) }),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    const { fullName, mobile, email, password } = req.body;
    const { user, student, loginId } = await createStudentAccount({ fullName, mobile, email, password });
    setSessionCookie(res, signSession(user.id, user.tokenVersion));
    const consultancy = await getSetting("consultancy");
    await notifyUser(user.id, {
      type: NotificationType.REGISTRATION_SUCCESS,
      title: `Welcome to ${consultancy.name}`,
      message: `Your account is created. Your login ID is ${loginId}. Complete your profile and pay the registration fee to receive your registration certificate.`,
    });
    res.status(201).json({ user: { id: user.id, loginId, fullName, role: "STUDENT", mustChangePassword: false, student: { id: student.id, status: student.status, registrationId: null } } });
  })
);

router.post(
  "/change-password",
  authenticate,
  validate({ body: z.object({ currentPassword: z.string().min(1), newPassword: passwordRule }) }),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw badRequest("Current password is incorrect");
    if (currentPassword === newPassword) throw badRequest("New password must be different from the current one");
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(newPassword, BCRYPT_ROUNDS), mustChangePassword: false, tokenVersion: { increment: 1 } },
    });
    setSessionCookie(res, signSession(updated.id, updated.tokenVersion)); // other sessions are signed out
    if (req.user!.role !== "STUDENT") await audit(req, { action: "auth.password_changed", entity: "User", entityId: user.id });
    res.json({ ok: true });
  })
);

router.post(
  "/forgot-password",
  passwordResetLimiter,
  validate({ body: z.object({ identifier: z.string().trim().min(3).max(120) }) }),
  asyncHandler(async (req, res) => {
    const { identifier } = req.body;
    const user = await prisma.user.findFirst({
      where: { deletedAt: null, isActive: true, OR: [{ email: { equals: identifier, mode: "insensitive" } }, { loginId: { equals: identifier, mode: "insensitive" } }] },
    });
    if (user?.email) {
      const token = randomToken(32);
      await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 60 * 60_000) } });
      const link = `${env.FRONTEND_URL.replace(/\/$/, "")}/reset-password?token=${token}`;
      const consultancy = await getSetting("consultancy");
      try {
        await sendEmail(user.email, "Reset your password", `Use this link to set a new password (valid for 1 hour):\n${link}\n\nIf you did not ask for this, ignore this message.`, consultancy.name);
      } catch (e) {
        // Without SMTP, expose the link in the server log during development only.
        if (!isProd) console.log(`[dev] password reset link for ${user.loginId}: ${link}`);
        else console.error("[auth] reset email failed:", (e as Error).message);
      }
    }
    // Same response whether or not the account exists.
    res.json({ ok: true, message: "If an account matches, a reset link has been sent to its email address." });
  })
);

router.post(
  "/reset-password",
  passwordResetLimiter,
  validate({ body: z.object({ token: z.string().min(20).max(200), newPassword: passwordRule }) }),
  asyncHandler(async (req, res) => {
    const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(req.body.token) } });
    if (!row || row.usedAt || row.expiresAt < new Date()) throw badRequest("This reset link is invalid or has expired");
    await prisma.$transaction([
      prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await bcrypt.hash(req.body.newPassword, BCRYPT_ROUNDS), mustChangePassword: false, tokenVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null } }),
      prisma.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    ]);
    res.json({ ok: true });
  })
);

export default router;
