import { randomUUID } from "node:crypto";
import { prisma, Tx } from "../lib/prisma";
import { badRequest, conflict, forbidden, notFound } from "../lib/http";
import { storage } from "../lib/storage";
import { safeFileName } from "../lib/files";
import { newReceiptNo, nextSequence } from "../lib/ids";
import { getCurrentAcademicYear, getSetting } from "./settings";
import { missingProfileFields } from "./students";
import { markPaymentSuccess } from "./payments";
import { notifyStudent, notifyUsers, NotificationType } from "./notify";

const PURPOSE = "REGISTRATION_FEE";
export const QR_KEY = "branding/payment-qr";

export async function paymentInfo(studentId: string) {
  const [fee, qr, student] = await Promise.all([
    getSetting("registrationFee"), getSetting("paymentQr"),
    prisma.student.findUniqueOrThrow({ where: { id: studentId }, select: { status: true, profile: true } }),
  ]);
  let hasQr = true;
  try { await storage.get(QR_KEY); } catch { hasQr = false; }
  const payment = await prisma.payment.findFirst({
    where: { studentId, purpose: PURPOSE, method: "QR" }, orderBy: { createdAt: "desc" },
    include: { reviews: { orderBy: { createdAt: "asc" }, select: { action: true, remarks: true, createdAt: true } } },
  });
  const missing = missingProfileFields(student.profile as any);
  return {
    fee: { amount: fee.amount, currency: fee.currency, description: fee.description },
    payeeName: qr.payeeName, upiId: qr.upiId, instructions: qr.instructions, hasQr,
    registered: student.status === "REGISTERED",
    profileComplete: missing.length === 0, missingFields: missing,
    payment: payment && { id: payment.id, referenceId: payment.referenceId, status: payment.status, utr: payment.utr, amount: payment.amount, submittedAt: payment.submittedAt, rejectionReason: payment.rejectionReason, reviewedAt: payment.reviewedAt, reviews: payment.reviews },
  };
}

/** Student uploads the payment screenshot. Nothing is confirmed here — the Admin must verify the payment. */
export async function submitQrPayment(studentId: string, userId: string, file: { buffer: Buffer; mime: string; ext: string; originalName: string }, utr: string) {
  const student = await prisma.student.findFirstOrThrow({ where: { id: studentId, deletedAt: null }, include: { profile: true } });
  if (student.status === "REGISTERED") throw conflict("Your registration is already confirmed", "ALREADY_REGISTERED");
  const missing = missingProfileFields(student.profile as any);
  if (missing.length) throw badRequest("Please complete your registration details before paying", { missing });
  const cleanUtr = utr.trim().toUpperCase();
  if (!/^[A-Z0-9\-]{6,30}$/.test(cleanUtr)) throw badRequest("Enter the transaction / UTR number exactly as shown in your payment app (6–30 letters or digits)");

  const key = `payments/${studentId}/${randomUUID()}.${file.ext}`;
  await storage.put(key, file.buffer, file.mime);

  const result = await prisma.$transaction(async (tx) => {
    // The same UTR can never be used twice (except to correct a rejected proof of the same student).
    const dupe = await tx.payment.findFirst({ where: { utr: cleanUtr, status: { in: ["PENDING_VERIFICATION", "SUCCESS"] }, NOT: { studentId } } });
    if (dupe) throw conflict("This transaction number has already been submitted. Please check the number or contact the consultancy.", "DUPLICATE_UTR");
    const open = await tx.payment.findFirst({ where: { studentId, purpose: PURPOSE, method: "QR", status: { in: ["PENDING_VERIFICATION", "REJECTED"] } }, orderBy: { createdAt: "desc" } });
    if (open?.status === "PENDING_VERIFICATION") throw conflict("Your payment proof is already waiting for verification", "ALREADY_PENDING");
    const fee = await getSetting("registrationFee");
    const now = new Date();
    if (open) {
      const p = await tx.payment.update({ where: { id: open.id }, data: { status: "PENDING_VERIFICATION", utr: cleanUtr, proofKey: key, proofName: safeFileName(file.originalName), proofMime: file.mime, submittedAt: now, rejectionReason: null, amount: fee.amount } });
      await tx.paymentReview.create({ data: { paymentId: p.id, action: "RESUBMITTED", byUserId: userId, remarks: `Corrected proof uploaded (previous file kept: ${open.proofKey})` } });
      return p;
    }
    const year = await getCurrentAcademicYear(tx as any);
    const p = await tx.payment.create({
      data: { studentId, purpose: PURPOSE, amount: fee.amount, currency: fee.currency, status: "PENDING_VERIFICATION", receiptNo: await newReceiptNo(tx), academicYearId: year.id, method: "QR",
        referenceId: `PAY-${now.getFullYear()}-${String(await nextSequence(tx, "payment-ref")).padStart(6, "0")}`, utr: cleanUtr, proofKey: key, proofName: safeFileName(file.originalName), proofMime: file.mime, submittedAt: now },
    });
    await tx.paymentReview.create({ data: { paymentId: p.id, action: "SUBMITTED", byUserId: userId } });
    return p;
  });

  // Tell the people who can verify it.
  const verifiers = await prisma.user.findMany({ where: { isActive: true, deletedAt: null, role: { name: { in: ["SUPER_ADMIN", "ADMIN"] } } }, select: { id: true, role: { select: { name: true } }, collegeScope: true, permissions: { select: { permission: { select: { code: true } } } } } });
  const college = student.profile?.collegeId;
  const ids = verifiers.filter((u) => u.role.name === "SUPER_ADMIN" || (u.permissions.some((x) => x.permission.code === "payments.verify") && (!u.collegeScope.length || (college && u.collegeScope.includes(college))))).map((u) => u.id);
  await notifyUsers(ids, { type: NotificationType.ANNOUNCEMENT, title: "Payment waiting for verification", message: `${student.profile?.fullName ?? "A student"} uploaded a registration payment proof (${result.referenceId}, UTR ${cleanUtr}).`, data: { paymentId: result.id } }, { skipExternal: true });
  return result;
}

export async function approveQrPayment(paymentId: string, adminId: string, remarks?: string) {
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p || p.method !== "QR") throw notFound("Payment not found");
  if (p.status !== "PENDING_VERIFICATION") throw badRequest(`This payment is ${p.status.replace("_", " ").toLowerCase()} and cannot be approved`);
  if (p.studentId && adminId === (await prisma.student.findUnique({ where: { id: p.studentId }, select: { userId: true } }))?.userId) throw forbidden("You cannot verify your own payment");
  const out = await markPaymentSuccess({
    paymentId, source: "QR_VERIFIED", method: "QR", verifiedById: adminId, recordedById: undefined,
    inTx: async (tx: Tx) => {
      await tx.payment.update({ where: { id: paymentId }, data: { reviewedById: adminId, reviewedAt: new Date(), rejectionReason: null } });
      await tx.paymentReview.create({ data: { paymentId, action: "APPROVED", byUserId: adminId, remarks } });
    },
  });
  return out;
}

export async function rejectQrPayment(paymentId: string, adminId: string, reason: string) {
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p || p.method !== "QR") throw notFound("Payment not found");
  if (p.status !== "PENDING_VERIFICATION") throw badRequest("Only payments waiting for verification can be rejected");
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: paymentId }, data: { status: "REJECTED", rejectionReason: reason, reviewedById: adminId, reviewedAt: new Date(), failureReason: reason } });
    await tx.paymentReview.create({ data: { paymentId, action: "REJECTED", byUserId: adminId, remarks: reason } });
  });
  await notifyStudent(p.studentId, { type: NotificationType.PAYMENT_FAILED, title: "Payment proof rejected", message: `Your payment proof (${p.referenceId}) was rejected: ${reason}. Please upload a corrected screenshot.`, data: { paymentId } });
}
