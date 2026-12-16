import { Router } from "express";
import { z } from "zod";
import { prisma, Prisma } from "../../lib/prisma";
import { asyncHandler, badRequest, idParam, notFound, validate, vq } from "../../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../../lib/pagination";
import { audit } from "../../lib/audit";
import { assertStudentAccess, requirePermission, requireSuperAdmin, studentScope } from "../../middleware/auth";
import { renderCertificatePdf } from "../../services/documents-pdf";
import { finalizeRegistration } from "../../services/payments";

const router = Router();
router.use(requirePermission("certificates.manage"));

router.get(
  "/",
  validate({ query: pageQuery.extend({ q: z.string().trim().max(100).optional(), revoked: z.enum(["true", "false"]).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const and: Prisma.CertificateWhereInput[] = [{ student: { deletedAt: null, ...studentScope(req.user!) } }];
    if (q.revoked) and.push(q.revoked === "true" ? { revokedAt: { not: null } } : { revokedAt: null });
    if (q.q) {
      const c = { contains: q.q, mode: "insensitive" as const };
      and.push({ OR: [{ certificateNo: c }, { student: { registrationId: c } }, { student: { profile: { is: { fullName: c } } } }] });
    }
    const where = { AND: and };
    const [items, total] = await Promise.all([
      prisma.certificate.findMany({ where, orderBy: { issuedAt: "desc" }, ...pageArgs(q), include: { student: { select: { id: true, registrationId: true, profile: { select: { fullName: true, college: { select: { name: true } } } } } } } }),
      prisma.certificate.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

router.get(
  "/:id/pdf",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const c = await prisma.certificate.findUnique({ where: { id: req.params.id } });
    if (!c) throw notFound();
    await assertStudentAccess(req.user!, c.studentId);
    const { pdf, fileName } = await renderCertificatePdf(c.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(pdf);
  })
);

/** Certificates are only ever issued for students whose fee payment was verified. This re-issues one that is missing/revoked. */
router.post(
  "/issue/:studentId",
  requireSuperAdmin,
  validate({ params: z.object({ studentId: z.string() }) }),
  asyncHandler(async (req, res) => {
    const paid = await prisma.payment.findFirst({ where: { studentId: req.params.studentId, status: "SUCCESS" } });
    if (!paid) throw badRequest("No successful payment on record — a certificate cannot be issued");
    const result = await prisma.$transaction((tx) => finalizeRegistration(tx, req.params.studentId));
    await audit(req, { action: "certificate.issue", entity: "Student", entityId: req.params.studentId, details: result });
    res.status(201).json(result);
  })
);

router.post(
  "/:id/revoke",
  requireSuperAdmin,
  validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5).max(300) }) }),
  asyncHandler(async (req, res) => {
    const c = await prisma.certificate.findUnique({ where: { id: req.params.id } });
    if (!c) throw notFound();
    await prisma.certificate.update({ where: { id: c.id }, data: { revokedAt: new Date(), revokedReason: req.body.reason } });
    await audit(req, { action: "certificate.revoke", entity: "Certificate", entityId: c.id, details: { reason: req.body.reason } });
    res.json({ ok: true });
  })
);

export default router;
