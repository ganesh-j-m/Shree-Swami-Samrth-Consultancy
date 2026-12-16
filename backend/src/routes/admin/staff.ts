import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { asyncHandler, conflict, forbidden, idParam, notFound, validate } from "../../lib/http";
import { randomPassword } from "../../lib/crypto";
import { audit } from "../../lib/audit";
import { requireSuperAdmin } from "../../middleware/auth";
import { PERMISSION_LIST } from "../../config/permissions";
import { BCRYPT_ROUNDS, passwordRule, roleId } from "../../services/students";
import { plain } from "../../lib/pagination";

const router = Router();
router.use(requireSuperAdmin); // staff management is Super Admin only, enforced server-side

const codes = PERMISSION_LIST.map((p) => p[0]) as [string, ...string[]];
const permissionArray = z.array(z.enum(codes)).max(codes.length);

const baseSelect = {
  id: true, loginId: true, fullName: true, email: true, mobile: true, isActive: true, collegeScope: true, lastLoginAt: true, createdAt: true, isDemo: true,
  permissions: { select: { permission: { select: { code: true } } } },
} as const;

const shape = (u: any) => ({ ...u, permissions: u.permissions.map((p: any) => p.permission.code), collegeScope: u.collegeScope ?? [] });

router.get("/permissions", (_req, res) => res.json(PERMISSION_LIST.map(([code, description]) => ({ code, description }))));

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({ where: { role: { name: "ADMIN" }, deletedAt: null }, orderBy: { createdAt: "desc" }, select: baseSelect });
    res.json(plain(users.map(shape)));
  })
);

router.post(
  "/",
  validate({
    body: z.object({
      loginId: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{4,30}$/, "Login ID: 4–30 letters, digits, - or _"),
      fullName: z.string().trim().min(2).max(100),
      email: z.string().trim().toLowerCase().email().optional(),
      mobile: z.string().trim().regex(/^[6-9]\d{9}$/).optional(),
      permissions: permissionArray.default([]),
      collegeScope: z.array(z.number().int()).default([]),
    }),
  }),
  asyncHandler(async (req, res) => {
    const b = req.body;
    if (await prisma.user.findFirst({ where: { loginId: { equals: b.loginId, mode: "insensitive" } } })) throw conflict("This login ID is already taken");
    const tempPassword = randomPassword();
    const perms = await prisma.permission.findMany({ where: { code: { in: b.permissions } } });
    const user = await prisma.user.create({
      data: {
        loginId: b.loginId, fullName: b.fullName, email: b.email, mobile: b.mobile, collegeScope: b.collegeScope,
        passwordHash: await bcrypt.hash(tempPassword, BCRYPT_ROUNDS), mustChangePassword: true, roleId: await roleId("ADMIN"),
        permissions: { create: perms.map((p) => ({ permissionId: p.id })) },
      },
      select: baseSelect,
    });
    await audit(req, { action: "staff.create", entity: "User", entityId: user.id, details: { loginId: b.loginId, permissions: b.permissions } });
    res.status(201).json({ ...plain(shape(user)), tempPassword });
  })
);

router.patch(
  "/:id",
  validate({
    params: idParam,
    body: z.object({
      fullName: z.string().trim().min(2).max(100).optional(),
      email: z.string().trim().toLowerCase().email().nullable().optional(),
      mobile: z.string().trim().regex(/^[6-9]\d{9}$/).nullable().optional(),
      isActive: z.boolean().optional(),
      permissions: permissionArray.optional(),
      collegeScope: z.array(z.number().int()).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findFirst({ where: { id: req.params.id, deletedAt: null }, include: { role: true } });
    if (!target) throw notFound();
    if (target.role.name !== "ADMIN") throw forbidden("Only Admin / Staff accounts can be edited here");
    const { permissions, ...rest } = req.body;
    const user = await prisma.$transaction(async (tx) => {
      if (permissions) {
        const perms = await tx.permission.findMany({ where: { code: { in: permissions } } });
        await tx.userPermission.deleteMany({ where: { userId: target.id } });
        await tx.userPermission.createMany({ data: perms.map((p) => ({ userId: target.id, permissionId: p.id })) });
      }
      return tx.user.update({
        where: { id: target.id },
        // Any permission / status change bumps tokenVersion so existing sessions are re-validated immediately.
        data: { ...rest, ...(permissions || rest.isActive === false ? { tokenVersion: { increment: 1 } } : {}) },
        select: baseSelect,
      });
    });
    await audit(req, { action: "staff.update", entity: "User", entityId: target.id, details: { ...rest, permissions } });
    res.json(plain(shape(user)));
  })
);

router.post(
  "/:id/reset-password",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findFirst({ where: { id: req.params.id, deletedAt: null, role: { name: "ADMIN" } } });
    if (!target) throw notFound();
    const tempPassword = randomPassword();
    await prisma.user.update({ where: { id: target.id }, data: { passwordHash: await bcrypt.hash(tempPassword, BCRYPT_ROUNDS), mustChangePassword: true, tokenVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null } });
    await audit(req, { action: "staff.reset_password", entity: "User", entityId: target.id });
    res.json({ tempPassword });
  })
);

export default router;
export { passwordRule };
