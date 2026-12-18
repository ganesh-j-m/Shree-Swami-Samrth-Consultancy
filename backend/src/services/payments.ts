import Razorpay from "razorpay";
import crypto from "node:crypto";
import { env, razorpayConfigured } from "../config/env";
import { prisma, Prisma, Tx } from "../lib/prisma";
import { badRequest, conflict, HttpError, notFound } from "../lib/http";
import { hmacHex, safeEqual, sha256 } from "../lib/crypto";
import { newCertificateNo, newReceiptNo, newRegistrationId } from "../lib/ids";
import { getCurrentAcademicYear, getSetting, registrationPaymentMode } from "./settings";
import { collegeOfStudent, postLedger } from "./ledger";
import { notifyStudent, NotificationType } from "./notify";
import { missingProfileFields, REQUIRED_DOCUMENTS } from "./students";
import { audit } from "../lib/audit";

const PURPOSE = "REGISTRATION_FEE";
export const paymentMode = env.PAYMENT_MODE;

let client: Razorpay | null = null;
function rzp(): Razorpay {
  if (!razorpayConfigured) throw new HttpError(503, "Online payments are not configured yet. Please contact the consultancy.", "PAYMENTS_UNAVAILABLE");
  client ??= new Razorpay({ key_id: env.RAZORPAY_KEY_ID!, key_secret: env.RAZORPAY_KEY_SECRET! });
  return client;
}

/** In mock mode the server signs with a key derived from JWT_SECRET so the SAME verification path is exercised in development. */
const signingSecret = () => (env.PAYMENT_MODE === "razorpay" ? env.RAZORPAY_KEY_SECRET! : sha256(env.JWT_SECRET + ":mock-gateway"));
const toPaise = (amount: Prisma.Decimal | number | string) => Math.round(Number(amount) * 100);

// ─────────────────────────── Eligibility to pay ───────────────────────────

export async function assertReadyForPayment(studentId: string) {
  const student = await prisma.student.findFirst({
    where: { id: studentId, deletedAt: null },
    include: { profile: true, documents: { where: { deletedAt: null }, select: { type: true } }, user: { select: { email: true, mobile: true } } },
  });
  if (!student) throw notFound("Student not found");
  if (student.status === "REGISTERED") throw conflict("You are already registered", "ALREADY_REGISTERED");
  const missing = missingProfileFields(student.profile as any);
  if (missing.length) throw badRequest("Please complete your profile before paying", { missing });
  const have = new Set(student.documents.map((d) => d.type as string));
  const missingDocs = REQUIRED_DOCUMENTS.filter((d) => !have.has(d));
  if (missingDocs.length) throw badRequest("Please upload the required documents before paying", { missingDocuments: missingDocs });
  return student;
}

// ─────────────────────────── Create order ───────────────────────────

export async function createPaymentOrder(studentId: string) {
  if ((await registrationPaymentMode()) !== "ONLINE") throw new HttpError(409, "Online payment is not enabled. Please pay by scanning the QR code and upload the screenshot.", "QR_PAYMENT_ONLY");
  const student = await assertReadyForPayment(studentId);
  const [fee, year] = await Promise.all([getSetting("registrationFee"), getCurrentAcademicYear()]);

  const payment = await prisma.$transaction(async (tx) =>
    tx.payment.create({
      data: {
        studentId,
        purpose: PURPOSE,
        amount: fee.amount,
        currency: fee.currency,
        status: "CREATED",
        receiptNo: await newReceiptNo(tx),
        academicYearId: year.id,
        method: "ONLINE",
        isDemo: env.PAYMENT_MODE === "mock",
      },
    })
  );

  let orderId: string;
  if (env.PAYMENT_MODE === "razorpay") {
    try {
      const order = await rzp().orders.create({
        amount: toPaise(fee.amount),
        currency: fee.currency,
        receipt: payment.receiptNo,
        notes: { studentId, paymentId: payment.id, purpose: PURPOSE },
      });
      orderId = order.id;
    } catch (e) {
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureReason: "Could not create gateway order" } });
      console.error("[payments] order creation failed", (e as Error).message);
      throw new HttpError(502, "The payment gateway is unavailable right now. Please try again shortly.", "GATEWAY_ERROR");
    }
  } else {
    orderId = `order_mock_${crypto.randomBytes(8).toString("hex")}`;
  }
  await prisma.payment.update({ where: { id: payment.id }, data: { razorpayOrderId: orderId, status: "PENDING" } });

  return {
    paymentId: payment.id,
    orderId,
    amount: toPaise(fee.amount),
    currency: fee.currency,
    receiptNo: payment.receiptNo,
    mode: env.PAYMENT_MODE,
    keyId: env.PAYMENT_MODE === "razorpay" ? env.RAZORPAY_KEY_ID : null,
    description: fee.description,
    prefill: { name: student.profile?.fullName, email: student.profile?.email ?? student.user.email, contact: student.profile?.mobile ?? student.user.mobile },
  };
}

// ─────────────────────────── Verify / capture ───────────────────────────

type SuccessArgs = {
  paymentId: string;
  razorpayPaymentId?: string;
  signature?: string;
  source: "CHECKOUT_VERIFY" | "WEBHOOK" | "OFFLINE" | "RECONCILE" | "QR_VERIFIED";
  verifiedById?: string;
  inTx?: (tx: Tx) => Promise<void>;
  method?: string;
  payload?: Prisma.InputJsonValue;
  recordedById?: string;
};

/** Issues the Registration ID + certificate record. Runs inside the same transaction that marks the payment successful. */
export async function finalizeRegistration(tx: Tx, studentId: string) {
  const student = await tx.student.findUniqueOrThrow({ where: { id: studentId }, include: { academicYear: true } });
  const year = student.academicYear ?? (await getCurrentAcademicYear(tx as any));
  const registrationId = student.registrationId ?? (await newRegistrationId(tx, year.label));

  const existing = await tx.certificate.findUnique({ where: { studentId_type: { studentId, type: "REGISTRATION" } } });
  let certificate = existing;
  if (!existing) {
    certificate = await tx.certificate.create({
      data: { studentId, type: "REGISTRATION", certificateNo: await newCertificateNo(tx), qrToken: crypto.randomBytes(18).toString("base64url") },
    });
  } else if (existing.revokedAt) {
    certificate = await tx.certificate.update({ where: { id: existing.id }, data: { revokedAt: null, revokedReason: null } });
  }
  await tx.student.update({
    where: { id: studentId },
    data: { status: "REGISTERED", registrationId, registeredAt: student.registeredAt ?? new Date(), academicYearId: year.id },
  });
  return { registrationId, certificateNo: certificate!.certificateNo };
}

/** The single place where a payment becomes SUCCESS. Row-locked and idempotent, so a checkout callback and a webhook
 *  racing each other (or a client double-submit) can never issue two registrations or process one payment twice. */
export async function markPaymentSuccess(a: SuccessArgs) {
  const outcome = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Payment" WHERE id = ${a.paymentId} FOR UPDATE`;
    if (!locked.length) throw notFound("Payment not found");
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: a.paymentId } });
    if (payment.status === "SUCCESS") return { already: true as const, payment };

    const other = await tx.payment.findFirst({
      where: { studentId: payment.studentId, purpose: payment.purpose, status: "SUCCESS", id: { not: payment.id } },
    });
    if (other) {
      // The student already paid. Keep this one for manual refund instead of registering twice.
      await tx.payment.update({ where: { id: payment.id }, data: { status: "PENDING", failureReason: "Duplicate successful payment — refund required" } });
      await tx.paymentTransaction.create({
        data: { paymentId: payment.id, razorpayPaymentId: a.razorpayPaymentId, status: "SUCCESS", source: a.source, amount: payment.amount, payload: { duplicate: true } },
      });
      return { already: true as const, duplicate: true as const, payment };
    }

    await tx.paymentTransaction.create({
      data: {
        paymentId: payment.id,
        razorpayPaymentId: a.razorpayPaymentId,
        razorpaySignature: a.signature,
        status: "SUCCESS",
        source: a.source,
        amount: payment.amount,
        method: a.method,
        payload: a.payload,
      },
    });
    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: { status: "SUCCESS", paidAt: new Date(), method: a.method === "OFFLINE" ? "OFFLINE" : payment.method, failureReason: null, recordedById: a.recordedById },
    });
    const reg = await finalizeRegistration(tx, payment.studentId);
    if (payment.purpose === PURPOSE) {
      await postLedger(tx, { type: "REGISTRATION_FEE", amount: Number(payment.amount), refType: "Payment", refId: payment.id, txnRef: payment.receiptNo, studentId: payment.studentId, collegeId: await collegeOfStudent(tx, payment.studentId), createdById: a.recordedById ?? a.verifiedById, verifiedById: a.verifiedById, reason: `Registration fee (${a.source})` });
    }
    if (a.inTx) await a.inTx(tx);
    return { already: false as const, payment: updated, reg };
  });

  if (!outcome.already) {
    const { reg, payment } = outcome;
    await notifyStudent(payment.studentId, {
      type: NotificationType.PAYMENT_SUCCESS,
      title: "Payment received",
      message: `We received your registration fee of ₹${Number(payment.amount).toLocaleString("en-IN")} (receipt ${payment.receiptNo}). Your Registration ID is ${reg.registrationId}.`,
      data: { paymentId: payment.id },
    });
    await notifyStudent(payment.studentId, {
      type: NotificationType.CERTIFICATE_READY,
      title: "Your registration certificate is ready",
      message: `Certificate ${reg.certificateNo} has been issued. You can download it from your dashboard.`,
    });
  }
  return outcome;
}

export async function verifyCheckout(studentId: string, input: { orderId: string; paymentId: string; signature: string }) {
  const payment = await prisma.payment.findFirst({ where: { razorpayOrderId: input.orderId, studentId } });
  if (!payment) throw notFound("Payment order not found");
  if (payment.status === "SUCCESS") return { status: "SUCCESS" as const, alreadyProcessed: true, receiptNo: payment.receiptNo };

  const expected = hmacHex(signingSecret(), `${input.orderId}|${input.paymentId}`);
  if (!safeEqual(expected, input.signature)) {
    await prisma.paymentTransaction.create({
      data: { paymentId: payment.id, razorpayPaymentId: null, status: "FAILED", source: "FAILURE", payload: { reason: "invalid_signature", claimedPaymentId: input.paymentId } },
    });
    throw badRequest("Payment verification failed. If money was deducted it will be reconciled automatically — please contact support.");
  }

  let method = env.PAYMENT_MODE === "mock" ? "MOCK" : undefined;
  let payload: Prisma.InputJsonValue | undefined;
  if (env.PAYMENT_MODE === "razorpay") {
    // Signature alone is not enough: confirm with Razorpay that this payment really belongs to this order and was captured for the right amount.
    let rp: any = await rzp().payments.fetch(input.paymentId);
    if (rp.order_id !== input.orderId) throw badRequest("Payment does not belong to this order");
    if (Number(rp.amount) !== toPaise(payment.amount) || rp.currency !== payment.currency) {
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureReason: "Amount mismatch reported by gateway" } });
      throw badRequest("Payment amount mismatch. Please contact support.");
    }
    if (rp.status === "authorized") rp = await rzp().payments.capture(input.paymentId, rp.amount, rp.currency);
    if (rp.status !== "captured") {
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "PENDING" } });
      return { status: "PENDING" as const, receiptNo: payment.receiptNo };
    }
    method = rp.method;
    payload = { method: rp.method, status: rp.status, bank: rp.bank ?? null, wallet: rp.wallet ?? null, vpa: rp.vpa ?? null };
  }
  const result = await markPaymentSuccess({
    paymentId: payment.id,
    razorpayPaymentId: input.paymentId,
    signature: input.signature,
    source: "CHECKOUT_VERIFY",
    method,
    payload,
  });
  return { status: "SUCCESS" as const, alreadyProcessed: result.already, receiptNo: payment.receiptNo, duplicate: (result as any).duplicate ?? false };
}

/** Called when the checkout widget reports failure or is dismissed. Advisory only: a later verified success can still win. */
export async function reportCheckoutFailure(studentId: string, orderId: string, reason?: string) {
  const payment = await prisma.payment.findFirst({ where: { razorpayOrderId: orderId, studentId } });
  if (!payment || payment.status === "SUCCESS" || payment.status === "FAILED") return;
  await prisma.$transaction([
    prisma.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureReason: (reason ?? "Payment cancelled or failed").slice(0, 200) } }),
    prisma.paymentTransaction.create({ data: { paymentId: payment.id, status: "FAILED", source: "FAILURE", payload: { reason: reason ?? null } } }),
  ]);
  await notifyStudent(studentId, {
    type: NotificationType.PAYMENT_FAILED,
    title: "Payment not completed",
    message: "Your payment was not completed. No registration was made. You can retry from your dashboard at any time.",
  });
}

/** Development-only stand-in for the Razorpay popup (PAYMENT_MODE=mock). Produces a properly signed callback and runs it through verifyCheckout. */
export async function mockCheckout(studentId: string, orderId: string, outcome: "success" | "failure") {
  if (env.PAYMENT_MODE !== "mock") throw new HttpError(404, "Not found", "NOT_FOUND");
  if (outcome === "failure") {
    await reportCheckoutFailure(studentId, orderId, "Simulated failure (mock gateway)");
    return { status: "FAILED" as const };
  }
  const paymentId = `pay_mock_${crypto.randomBytes(8).toString("hex")}`;
  const signature = hmacHex(signingSecret(), `${orderId}|${paymentId}`);
  return verifyCheckout(studentId, { orderId, paymentId, signature });
}

// ─────────────────────────── Webhook ───────────────────────────

export async function handleWebhook(rawBody: Buffer, signature: string | undefined) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) throw new HttpError(503, "Webhook not configured", "WEBHOOK_DISABLED");
  if (!signature || !safeEqual(hmacHex(env.RAZORPAY_WEBHOOK_SECRET, rawBody), signature)) throw new HttpError(400, "Invalid signature", "BAD_SIGNATURE");
  const event = JSON.parse(rawBody.toString("utf8"));
  const type: string = event.event;
  const entity = event.payload?.payment?.entity;

  if ((type === "payment.captured" || type === "order.paid") && entity?.order_id) {
    const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: entity.order_id } });
    if (payment && toPaise(payment.amount) === Number(entity.amount)) {
      await markPaymentSuccess({
        paymentId: payment.id,
        razorpayPaymentId: entity.id,
        source: "WEBHOOK",
        method: entity.method,
        payload: { event: type, method: entity.method },
      });
    }
  } else if (type === "payment.failed" && entity?.order_id) {
    const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: entity.order_id } });
    if (payment && (payment.status === "CREATED" || payment.status === "PENDING")) {
      await prisma.$transaction([
        prisma.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureReason: String(entity.error_description ?? "Payment failed").slice(0, 200) } }),
        prisma.paymentTransaction.create({ data: { paymentId: payment.id, razorpayPaymentId: null, status: "FAILED", source: "WEBHOOK", payload: { event: type } } }),
      ]);
    }
  } else if (type === "refund.processed") {
    const rpPaymentId = event.payload?.refund?.entity?.payment_id;
    const tx = rpPaymentId ? await prisma.paymentTransaction.findUnique({ where: { razorpayPaymentId: rpPaymentId } }) : null;
    if (tx) await applyRefund(tx.paymentId, "Refund processed by gateway", null, event.payload?.refund?.entity?.id);
  }
  return { received: true };
}

// ─────────────────────────── Refund / reconcile / offline ───────────────────────────

async function applyRefund(paymentId: string, reason: string, byUserId: string | null, refundId?: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status === "REFUNDED") return payment;
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: paymentId }, data: { status: "REFUNDED", refundedAt: new Date(), refundReason: reason } });
    await tx.paymentTransaction.create({ data: { paymentId, status: "REFUNDED", source: "REFUND", amount: payment.amount, razorpayRefundId: refundId, payload: { reason } } });
    const fee = await tx.ledgerEntry.findUnique({ where: { type_refType_refId: { type: "REGISTRATION_FEE", refType: "Payment", refId: paymentId } } });
    if (fee) await postLedger(tx, { type: "ADJUSTMENT", amount: -Number(payment.amount), previousAmount: Number(payment.amount), refType: "PaymentRefund", refId: paymentId, txnRef: payment.receiptNo, studentId: payment.studentId, collegeId: fee.collegeId, createdById: byUserId, verifiedById: byUserId, reason, adjustsEntryId: fee.id });
    await tx.certificate.updateMany({ where: { studentId: payment.studentId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "Registration fee refunded" } });
    await tx.student.update({ where: { id: payment.studentId }, data: { status: "SUBMITTED" } });
    await audit(null, { action: "payment.refund", entity: "Payment", entityId: paymentId, details: { reason } }, tx, byUserId);
  });
  await notifyStudent(payment.studentId, {
    type: NotificationType.PAYMENT_REFUNDED,
    title: "Registration fee refunded",
    message: `Your registration fee (receipt ${payment.receiptNo}) was refunded. Your registration certificate is no longer valid.`,
  });
  return payment;
}

export async function refundPayment(paymentId: string, reason: string, byUserId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { transactions: true } });
  if (!payment) throw notFound("Payment not found");
  if (payment.status !== "SUCCESS") throw badRequest("Only successful payments can be refunded");
  let refundId: string | undefined;
  const rpTx = payment.transactions.find((t) => t.razorpayPaymentId && t.status === "SUCCESS");
  if (env.PAYMENT_MODE === "razorpay" && payment.method !== "OFFLINE" && rpTx?.razorpayPaymentId) {
    try {
      const r = await rzp().payments.refund(rpTx.razorpayPaymentId, { amount: toPaise(payment.amount), notes: { reason } });
      refundId = r.id;
    } catch (e) {
      throw new HttpError(502, "The gateway rejected the refund. Check the Razorpay dashboard.", "GATEWAY_ERROR", { message: (e as any)?.error?.description });
    }
  }
  await applyRefund(paymentId, reason, byUserId, refundId);
  return prisma.payment.findUnique({ where: { id: paymentId } });
}

/** Asks Razorpay what really happened to an order and brings our records in line (for payments stuck in PENDING/FAILED). */
export async function reconcilePayment(paymentId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw notFound("Payment not found");
  if (payment.status === "SUCCESS" || payment.status === "REFUNDED") return { status: payment.status, note: "Already final" };
  if (env.PAYMENT_MODE !== "razorpay" || !payment.razorpayOrderId) return { status: payment.status, note: "Nothing to reconcile in mock/offline mode" };
  const list: any = await rzp().orders.fetchPayments(payment.razorpayOrderId);
  const captured = (list.items ?? []).find((p: any) => p.status === "captured" && Number(p.amount) === toPaise(payment.amount));
  if (captured) {
    await markPaymentSuccess({ paymentId, razorpayPaymentId: captured.id, source: "RECONCILE", method: captured.method, payload: { reconciled: true } });
    return { status: "SUCCESS", note: "Payment was captured at the gateway — records updated" };
  }
  return { status: payment.status, note: "No captured payment found at the gateway for this order" };
}

export async function recordOfflinePayment(opts: { studentId: string; amount: number; reference: string; byUserId: string }) {
  const student = await prisma.student.findFirst({ where: { id: opts.studentId, deletedAt: null } });
  if (!student) throw notFound("Student not found");
  if (student.status === "REGISTERED") throw conflict("Student is already registered", "ALREADY_REGISTERED");
  const year = await getCurrentAcademicYear();
  const payment = await prisma.$transaction(async (tx) =>
    tx.payment.create({
      data: {
        studentId: opts.studentId,
        purpose: PURPOSE,
        amount: opts.amount,
        status: "PENDING",
        method: "OFFLINE",
        receiptNo: await newReceiptNo(tx),
        academicYearId: year.id,
        recordedById: opts.byUserId,
      },
    })
  );
  await markPaymentSuccess({
    paymentId: payment.id,
    source: "OFFLINE",
    method: "OFFLINE",
    payload: { reference: opts.reference },
    recordedById: opts.byUserId,
  });
  return prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
}
