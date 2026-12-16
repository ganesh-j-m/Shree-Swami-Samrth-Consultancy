import { prisma, Prisma } from "../lib/prisma";
import { badRequest, conflict, notFound } from "../lib/http";
import { audit } from "../lib/audit";
import type { Request } from "express";
import type { ApplicationStatus } from "../generated/prisma/enums";
import { notifyStudent, NotificationType, NotificationTypeName } from "./notify";

const STATUS_COPY: Record<ApplicationStatus, { type: NotificationTypeName; title: string; message: (s: string) => string }> = {
  APPLIED: { type: NotificationType.APPLICATION_UPDATE, title: "Application recorded", message: (s) => `Your application for "${s}" has been recorded.` },
  UNDER_REVIEW: { type: NotificationType.APPLICATION_UPDATE, title: "Application under review", message: (s) => `Your application for "${s}" is now under review.` },
  APPROVED: { type: NotificationType.APPLICATION_APPROVED, title: "Application approved", message: (s) => `Good news — your application for "${s}" was approved.` },
  REJECTED: { type: NotificationType.APPLICATION_REJECTED, title: "Application not successful", message: (s) => `Your application for "${s}" was not successful this time. See the remarks for details.` },
  AWARDED: { type: NotificationType.SCHOLARSHIP_AWARDED, title: "Scholarship awarded", message: (s) => `Congratulations! You have been awarded the scholarship "${s}".` },
  PAYMENT_RECEIVED: { type: NotificationType.SCHOLARSHIP_PAYMENT_RECEIVED, title: "Scholarship payment received", message: (s) => `The scholarship payment for "${s}" has been marked as received.` },
};

export async function applyToScholarship(studentId: string, scholarshipId: string) {
  const [student, sch] = await Promise.all([
    prisma.student.findFirst({ where: { id: studentId, deletedAt: null } }),
    prisma.scholarship.findFirst({ where: { id: scholarshipId, deletedAt: null } }),
  ]);
  if (!student) throw notFound("Student not found");
  if (student.status !== "REGISTERED") throw badRequest("Complete your registration (including the fee) before applying to scholarships");
  if (!sch) throw notFound("Scholarship not found");
  if (sch.status !== "ACTIVE") throw badRequest("This scholarship is not open for applications");
  if (sch.deadline && sch.deadline.getTime() < Date.now()) throw badRequest("The application deadline has passed");
  const existing = await prisma.scholarshipApplication.findUnique({ where: { studentId_scholarshipId: { studentId, scholarshipId } } });
  if (existing) throw conflict("You have already applied for this scholarship", "ALREADY_APPLIED");
  return prisma.$transaction(async (tx) => {
    const app = await tx.scholarshipApplication.create({ data: { studentId, scholarshipId, status: "APPLIED" } });
    await tx.applicationStatusHistory.create({ data: { applicationId: app.id, toStatus: "APPLIED", remarks: "Application submitted" } });
    return app;
  });
}

type StatusUpdate = {
  applicationId: string;
  status: ApplicationStatus;
  remarks?: string;
  amount?: number;
  awardDate?: Date;
  awardLetterDocId?: string;
};

/** Staff updates a student's result. Every change is written to the status history and the admin audit log,
 *  and the student is notified immediately (in-app, plus e-mail / SMS / WhatsApp where configured). */
export async function updateApplicationStatus(req: Request, u: StatusUpdate) {
  const app = await prisma.scholarshipApplication.findUnique({ where: { id: u.applicationId }, include: { scholarship: true, award: true } });
  if (!app) throw notFound("Application not found");
  const needsAmount = u.status === "AWARDED" || u.status === "PAYMENT_RECEIVED";
  const amount = u.amount ?? (app.award ? Number(app.award.amount) : undefined);
  if (needsAmount && (amount === undefined || amount <= 0)) throw badRequest("Enter the scholarship amount for awarded applications");

  const by = req.user!.id;
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.scholarshipApplication.update({
      where: { id: app.id },
      data: { status: u.status, remarks: u.remarks ?? app.remarks, updatedById: by },
    });
    await tx.applicationStatusHistory.create({ data: { applicationId: app.id, fromStatus: app.status, toStatus: u.status, remarks: u.remarks, changedById: by } });
    let award = app.award;
    if (needsAmount) {
      award = await tx.scholarshipAward.upsert({
        where: { applicationId: app.id },
        create: {
          applicationId: app.id,
          amount: amount!,
          awardDate: u.awardDate ?? new Date(),
          awardLetterDocId: u.awardLetterDocId,
          remarks: u.remarks,
          createdById: by,
          isDemo: false,
        },
        update: {
          amount: amount!,
          ...(u.awardDate ? { awardDate: u.awardDate } : {}),
          ...(u.awardLetterDocId ? { awardLetterDocId: u.awardLetterDocId } : {}),
          ...(u.remarks ? { remarks: u.remarks } : {}),
        },
      });
    }
    await audit(req, {
      action: "application.status",
      entity: "ScholarshipApplication",
      entityId: app.id,
      details: { from: app.status, to: u.status, amount: amount ?? null, remarks: u.remarks ?? null },
    }, tx);
    return { updated, award };
  });

  if (u.status !== app.status || needsAmount) {
    const copy = STATUS_COPY[u.status];
    const extra = needsAmount && amount ? ` Amount: ₹${amount.toLocaleString("en-IN")}.` : "";
    await notifyStudent(app.studentId, {
      type: copy.type,
      title: copy.title,
      message: copy.message(app.scholarship.name) + extra + (u.remarks ? ` Remarks: ${u.remarks}` : ""),
      data: { applicationId: app.id, scholarshipId: app.scholarshipId, status: u.status },
    });
  }
  return result;
}

// ───────── Scholarship confirmation workflow ─────────
// Student reports received → staff verify documents → Super Admin approves → verified statistics update.

export async function reportAwardReceived(studentId: string, applicationId: string, input: { amount: number; note?: string; evidenceDocId?: string }) {
  const app = await prisma.scholarshipApplication.findFirst({ where: { id: applicationId, studentId }, include: { scholarship: true, award: true } });
  if (!app) throw notFound("Application not found");
  if (app.award?.verificationStatus === "APPROVED") throw conflict("This award is already verified", "ALREADY_VERIFIED");
  const open = await prisma.scholarshipVerification.findFirst({ where: { applicationId, status: { in: ["REPORTED", "ADMIN_VERIFIED"] } } });
  if (open) throw conflict("A verification request is already in progress for this application", "ALREADY_REPORTED");
  if (input.evidenceDocId) {
    const doc = await prisma.uploadedDocument.findFirst({ where: { id: input.evidenceDocId, studentId, deletedAt: null } });
    if (!doc) throw badRequest("Evidence document not found");
  }
  return prisma.scholarshipVerification.create({
    data: { applicationId, status: "REPORTED", reportedAmount: input.amount, studentNote: input.note, evidenceDocId: input.evidenceDocId },
  });
}

export async function adminVerifyReport(req: Request, verificationId: string, decision: "VERIFY" | "REJECT", note?: string) {
  const v = await prisma.scholarshipVerification.findUnique({ where: { id: verificationId }, include: { application: { include: { scholarship: true } } } });
  if (!v) throw notFound("Verification request not found");
  if (v.status !== "REPORTED") throw badRequest("This request is not waiting for staff verification");
  const status = decision === "VERIFY" ? "ADMIN_VERIFIED" : "REJECTED";
  const upd = await prisma.$transaction(async (tx) => {
    const r = await tx.scholarshipVerification.update({
      where: { id: v.id },
      data: { status, adminId: req.user!.id, adminNote: note, adminVerifiedAt: new Date() },
    });
    if (decision === "VERIFY") {
      await tx.scholarshipAward.upsert({
        where: { applicationId: v.applicationId },
        create: { applicationId: v.applicationId, amount: v.reportedAmount ?? v.application.scholarship.amount ?? 0, awardDate: new Date(), verificationStatus: "ADMIN_VERIFIED", createdById: req.user!.id, remarks: note },
        update: { verificationStatus: "ADMIN_VERIFIED", ...(v.reportedAmount ? { amount: v.reportedAmount } : {}) },
      });
    }
    await audit(req, { action: `award.${decision.toLowerCase()}`, entity: "ScholarshipVerification", entityId: v.id, details: { note: note ?? null } }, tx);
    return r;
  });
  await notifyStudent(v.application.studentId, {
    type: NotificationType.AWARD_VERIFICATION,
    title: decision === "VERIFY" ? "Your award report was verified" : "Your award report needs attention",
    message:
      decision === "VERIFY"
        ? `Our team verified your report for "${v.application.scholarship.name}". It is now awaiting final approval.`
        : `We could not verify your report for "${v.application.scholarship.name}".${note ? ` Reason: ${note}` : ""}`,
  });
  return upd;
}

export async function superApproveReport(req: Request, verificationId: string, decision: "APPROVE" | "REJECT", note?: string) {
  const v = await prisma.scholarshipVerification.findUnique({ where: { id: verificationId }, include: { application: { include: { scholarship: true, award: true } } } });
  if (!v) throw notFound("Verification request not found");
  if (v.status !== "ADMIN_VERIFIED") throw badRequest("Staff verification is required before final approval");
  const approved = decision === "APPROVE";
  await prisma.$transaction(async (tx) => {
    await tx.scholarshipVerification.update({
      where: { id: v.id },
      data: { status: approved ? "APPROVED" : "REJECTED", approverId: req.user!.id, approverNote: note, approvedAt: new Date() },
    });
    if (approved) {
      await tx.scholarshipAward.update({
        where: { applicationId: v.applicationId },
        data: { verificationStatus: "APPROVED", approvedById: req.user!.id, approvedAt: new Date() },
      });
      if (v.application.status !== "AWARDED" && v.application.status !== "PAYMENT_RECEIVED") {
        await tx.scholarshipApplication.update({ where: { id: v.applicationId }, data: { status: "AWARDED", updatedById: req.user!.id } });
        await tx.applicationStatusHistory.create({ data: { applicationId: v.applicationId, fromStatus: v.application.status, toStatus: "AWARDED", remarks: "Award verified and approved", changedById: req.user!.id } });
      }
    } else {
      await tx.scholarshipAward.updateMany({ where: { applicationId: v.applicationId }, data: { verificationStatus: "REJECTED" } });
    }
    await audit(req, { action: `award.final_${decision.toLowerCase()}`, entity: "ScholarshipVerification", entityId: v.id, details: { note: note ?? null } }, tx);
  });
  await notifyStudent(v.application.studentId, {
    type: NotificationType.AWARD_VERIFICATION,
    title: approved ? "Scholarship award verified" : "Scholarship award not approved",
    message: approved
      ? `Your scholarship "${v.application.scholarship.name}" has been verified and recorded.`
      : `Your award report for "${v.application.scholarship.name}" was not approved.${note ? ` Reason: ${note}` : ""}`,
  });
}

/** Staff-created awards (via the results screen) go through the same verification gate before they count publicly. */
export async function submitAwardForVerification(req: Request, awardId: string) {
  const award = await prisma.scholarshipAward.findUnique({ where: { id: awardId } });
  if (!award) throw notFound("Award not found");
  if (award.verificationStatus === "APPROVED") throw conflict("Already approved");
  const exists = await prisma.scholarshipVerification.findFirst({ where: { applicationId: award.applicationId, status: { in: ["REPORTED", "ADMIN_VERIFIED"] } } });
  if (exists) throw conflict("A verification is already in progress");
  const v = await prisma.scholarshipVerification.create({
    data: { applicationId: award.applicationId, status: "ADMIN_VERIFIED", reportedAmount: award.amount, adminId: req.user!.id, adminVerifiedAt: new Date(), adminNote: "Recorded and verified by staff" },
  });
  await prisma.scholarshipAward.update({ where: { id: awardId }, data: { verificationStatus: "ADMIN_VERIFIED" } });
  await audit(req, { action: "award.submit_for_approval", entity: "ScholarshipAward", entityId: awardId }, undefined);
  return v;
}

export type AwardWhere = Prisma.ScholarshipAwardWhereInput;
export const VERIFIED_AWARD: AwardWhere = { verificationStatus: "APPROVED" };
