import { prisma, Prisma } from "../lib/prisma";
import { badRequest, conflict, notFound } from "../lib/http";
import { postLedger } from "./ledger";
import { notifyUsers, NotificationType } from "./notify";

export interface ReceiptInput { studentName: string; studentMobile: string; category?: string | null; amount: number; paymentDate: Date; txnRef: string }

/** College staff record a scholarship payment their college received. It is PENDING (not confirmed) until an Admin verifies it. */
export async function createReceipt(collegeId: number, userId: string, i: ReceiptInput) {
  if (i.paymentDate.getTime() > Date.now() + 86_400_000) throw badRequest("Payment date cannot be in the future");
  const ref = i.txnRef.trim().toUpperCase();
  const dup = await prisma.scholarshipReceipt.findUnique({ where: { txnRef: ref } });
  if (dup) throw conflict("A receipt with this transaction reference already exists", "DUPLICATE_TXN");
  // Match a registration record by mobile inside the SAME college only.
  const match = await prisma.student.findFirst({ where: { deletedAt: null, profile: { is: { collegeId, mobile: i.studentMobile } } }, select: { id: true } });
  let r;
  try {
    r = await prisma.scholarshipReceipt.create({ data: { studentId: match?.id ?? null, studentName: i.studentName.trim(), studentMobile: i.studentMobile, collegeId, category: i.category?.trim() || null, amount: i.amount, paymentDate: i.paymentDate, txnRef: ref, createdById: userId } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw conflict("A receipt with this transaction reference already exists", "DUPLICATE_TXN");
    throw e;
  }
  const staff = await prisma.user.findMany({ where: { isActive: true, deletedAt: null, role: { name: { in: ["SUPER_ADMIN", "ADMIN"] } } }, select: { id: true, role: { select: { name: true } }, collegeScope: true, permissions: { select: { permission: { select: { code: true } } } } } });
  const ids = staff.filter((u) => u.role.name === "SUPER_ADMIN" || (u.permissions.some((x) => x.permission.code === "payments.verify") && (!u.collegeScope.length || u.collegeScope.includes(collegeId)))).map((u) => u.id);
  await notifyUsers(ids, { type: NotificationType.ANNOUNCEMENT, title: "Scholarship receipt waiting for verification", message: `${r.studentName}: ₹${Number(r.amount).toLocaleString("en-IN")} (ref ${r.txnRef}) entered by college staff.`, data: { receiptId: r.id } }, { skipExternal: true });
  return r;
}

/** Verification is the single place a receipt becomes money: status change + immutable ledger entry in ONE database transaction. */
export async function verifyReceipt(id: string, adminId: string, remarks?: string) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ status: string }>>`SELECT status::text FROM "ScholarshipReceipt" WHERE id = ${id} FOR UPDATE`;
    if (!locked.length) throw notFound("Receipt not found");
    if (locked[0].status !== "PENDING") throw conflict(`Receipt is already ${locked[0].status.toLowerCase()}`, "ALREADY_REVIEWED");
    const r = await tx.scholarshipReceipt.update({ where: { id }, data: { status: "VERIFIED", verifiedById: adminId, verifiedAt: new Date(), remarks: remarks ?? null } });
    await postLedger(tx, { type: "SCHOLARSHIP_RECEIPT", amount: Number(r.amount), refType: "ScholarshipReceipt", refId: r.id, txnRef: r.txnRef, studentId: r.studentId, collegeId: r.collegeId, createdById: r.createdById, verifiedById: adminId, reason: "Scholarship payment received (verified)", at: new Date() });
    return r;
  });
}

export async function rejectReceipt(id: string, adminId: string, reason: string) {
  const r = await prisma.scholarshipReceipt.updateMany({ where: { id, status: "PENDING" }, data: { status: "REJECTED", verifiedById: adminId, verifiedAt: new Date(), remarks: reason } });
  if (!r.count) throw conflict("Receipt is not pending", "ALREADY_REVIEWED");
}
