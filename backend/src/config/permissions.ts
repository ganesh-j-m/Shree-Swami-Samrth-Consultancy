/**
 * Module-level permissions that a Super Admin can grant to Admin / Staff users.
 * Super Admin implicitly has every permission. Students never have any.
 */
export const PERMISSION_LIST = [
  ["students.view", "View student records"],
  ["students.create", "Register / add students and bulk import"],
  ["students.edit", "Edit student details"],
  ["students.export", "Export student records"],
  ["documents.verify", "Verify student documents"],
  ["scholarships.manage", "Create and edit scholarship opportunities"],
  ["applications.manage", "Manage scholarship applications"],
  ["results.update", "Update scholarship statuses and award details"],
  ["awards.verify", "Verify student-reported scholarship awards (step 1 of 2)"],
  ["payments.view", "View payment status and receipts"],
  ["notifications.send", "Send notifications to students"],
  ["reports.view", "Generate reports and view analytics"],
  ["colleges.manage", "Manage colleges"],
  ["certificates.manage", "Issue and view certificates"],
  ["tickets.manage", "Answer student support tickets"],
  ["content.manage", "Manage website content (stories, testimonials, enquiries)"],
  ["payments.verify", "Verify QR registration payments, scholarship receipts and manage the payment QR"],
  ["finance.audit", "View the financial audit ledger and audit reports"],
  ["documents.manage", "Manage Important Documents & Instructions and the All Student Documents section"],
] as const;

export type PermissionCode = (typeof PERMISSION_LIST)[number][0];

/** Actions that only a Super Admin can perform, regardless of granted permissions. */
export const SUPER_ADMIN_ONLY = [
  "staff.manage",
  "settings.manage",
  "payments.refund",
  "payments.offline",
  "awards.approve",
  "students.activate",
] as const;
