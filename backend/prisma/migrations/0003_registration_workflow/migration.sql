-- 0003_registration_workflow: QR payment verification, final application, 14-slot documents, instructions,
-- announcements, scholarship receipts and the immutable financial ledger. Idempotent and additive:
-- no existing student, payment, document or college row is changed or removed.

ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'PENDING_VERIFICATION';
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'REJECTED';

DO $$ BEGIN CREATE TYPE "ApplicationFormStatus" AS ENUM ('DRAFT','INFO_SUBMITTED','SUBMITTED','UNDER_REVIEW','CORRECTION_REQUIRED','DOCUMENTS_VERIFIED','APPROVED','REJECTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "InfoDocStatus" AS ENUM ('DRAFT','PUBLISHED','ARCHIVED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "LedgerType" AS ENUM ('REGISTRATION_FEE','SCHOLARSHIP_RECEIPT','ADJUSTMENT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "referenceId" TEXT, ADD COLUMN IF NOT EXISTS "utr" TEXT, ADD COLUMN IF NOT EXISTS "proofKey" TEXT,
  ADD COLUMN IF NOT EXISTS "proofName" TEXT, ADD COLUMN IF NOT EXISTS "proofMime" TEXT, ADD COLUMN IF NOT EXISTS "submittedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewedById" TEXT, ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_referenceId_key" ON "Payment"("referenceId");

CREATE TABLE IF NOT EXISTS "PaymentReview" (
  "id" TEXT PRIMARY KEY, "paymentId" TEXT NOT NULL REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "action" TEXT NOT NULL, "byUserId" TEXT, "remarks" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS "PaymentReview_paymentId_idx" ON "PaymentReview"("paymentId");

ALTER TABLE "UploadedDocument" ADD COLUMN IF NOT EXISTS "slot" TEXT, ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "reuploadRequested" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "UploadedDocument_studentId_slot_idx" ON "UploadedDocument"("studentId","slot");

CREATE TABLE IF NOT EXISTS "DocumentAccessLog" (
  "id" TEXT PRIMARY KEY, "documentId" TEXT NOT NULL, "userId" TEXT, "action" TEXT NOT NULL, "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS "DocumentAccessLog_documentId_idx" ON "DocumentAccessLog"("documentId");

CREATE TABLE IF NOT EXISTS "FinalApplication" (
  "id" TEXT PRIMARY KEY, "studentId" TEXT NOT NULL REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "status" "ApplicationFormStatus" NOT NULL DEFAULT 'DRAFT', "data" JSONB NOT NULL DEFAULT '{}', "step" INTEGER NOT NULL DEFAULT 0,
  "currentVersion" INTEGER NOT NULL DEFAULT 0, "applicationRef" TEXT, "infoSubmittedAt" TIMESTAMP(3), "submittedAt" TIMESTAMP(3),
  "adminRemarks" TEXT, "reviewedById" TEXT, "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX IF NOT EXISTS "FinalApplication_studentId_key" ON "FinalApplication"("studentId");
CREATE UNIQUE INDEX IF NOT EXISTS "FinalApplication_applicationRef_key" ON "FinalApplication"("applicationRef");
CREATE INDEX IF NOT EXISTS "FinalApplication_status_idx" ON "FinalApplication"("status");

CREATE TABLE IF NOT EXISTS "FinalApplicationVersion" (
  "id" TEXT PRIMARY KEY, "applicationId" TEXT NOT NULL REFERENCES "FinalApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "version" INTEGER NOT NULL, "data" JSONB NOT NULL, "note" TEXT, "submittedById" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX IF NOT EXISTS "FinalApplicationVersion_applicationId_version_key" ON "FinalApplicationVersion"("applicationId","version");

CREATE TABLE IF NOT EXISTS "InfoDocument" (
  "id" TEXT PRIMARY KEY, "title" TEXT NOT NULL, "description" TEXT NOT NULL DEFAULT '', "category" TEXT NOT NULL DEFAULT 'INSTRUCTIONS',
  "status" "InfoDocStatus" NOT NULL DEFAULT 'DRAFT', "storageKey" TEXT NOT NULL, "originalName" TEXT NOT NULL, "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL, "version" INTEGER NOT NULL DEFAULT 1, "uploadedById" TEXT, "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS "InfoDocument_status_idx" ON "InfoDocument"("status");

CREATE TABLE IF NOT EXISTS "Announcement" (
  "id" TEXT PRIMARY KEY, "title" TEXT NOT NULL, "message" TEXT NOT NULL, "priority" TEXT NOT NULL DEFAULT 'NORMAL',
  "publishAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "deadline" TIMESTAMP(3), "actionLink" TEXT,
  "requiresAction" BOOLEAN NOT NULL DEFAULT false, "audience" JSONB NOT NULL, "closedAt" TIMESTAMP(3), "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS "Announcement_createdAt_idx" ON "Announcement"("createdAt");

CREATE TABLE IF NOT EXISTS "AnnouncementRecipient" (
  "id" TEXT PRIMARY KEY, "announcementId" TEXT NOT NULL REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL, "readAt" TIMESTAMP(3), "completedAt" TIMESTAMP(3), "lastRemindedAt" TIMESTAMP(3));
CREATE UNIQUE INDEX IF NOT EXISTS "AnnouncementRecipient_announcementId_userId_key" ON "AnnouncementRecipient"("announcementId","userId");
CREATE INDEX IF NOT EXISTS "AnnouncementRecipient_userId_readAt_idx" ON "AnnouncementRecipient"("userId","readAt");

CREATE TABLE IF NOT EXISTS "ScholarshipReceipt" (
  "id" TEXT PRIMARY KEY, "studentId" TEXT, "studentName" TEXT NOT NULL, "studentMobile" TEXT NOT NULL, "collegeId" INTEGER NOT NULL, "category" TEXT, "amount" DECIMAL(12,2) NOT NULL,
  "paymentDate" DATE NOT NULL, "txnRef" TEXT NOT NULL, "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
  "createdById" TEXT NOT NULL, "verifiedById" TEXT, "verifiedAt" TIMESTAMP(3), "remarks" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX IF NOT EXISTS "ScholarshipReceipt_txnRef_key" ON "ScholarshipReceipt"("txnRef");
CREATE INDEX IF NOT EXISTS "ScholarshipReceipt_collegeId_status_idx" ON "ScholarshipReceipt"("collegeId","status");
CREATE INDEX IF NOT EXISTS "ScholarshipReceipt_studentId_idx" ON "ScholarshipReceipt"("studentId");

CREATE TABLE IF NOT EXISTS "LedgerEntry" (
  "id" TEXT PRIMARY KEY, "type" "LedgerType" NOT NULL, "amount" DECIMAL(14,2) NOT NULL, "previousAmount" DECIMAL(14,2) NOT NULL,
  "newAmount" DECIMAL(14,2) NOT NULL, "difference" DECIMAL(14,2) NOT NULL, "txnRef" TEXT, "refType" TEXT NOT NULL, "refId" TEXT NOT NULL,
  "studentId" TEXT, "collegeId" INTEGER, "createdById" TEXT, "verifiedById" TEXT, "reason" TEXT, "adjustsEntryId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX IF NOT EXISTS "LedgerEntry_type_refType_refId_key" ON "LedgerEntry"("type","refType","refId");
CREATE INDEX IF NOT EXISTS "LedgerEntry_collegeId_createdAt_idx" ON "LedgerEntry"("collegeId","createdAt");
CREATE INDEX IF NOT EXISTS "LedgerEntry_studentId_idx" ON "LedgerEntry"("studentId");

-- The ledger is append-only: the database itself refuses to change or remove a financial record.
CREATE OR REPLACE FUNCTION ledger_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'LedgerEntry is immutable: record a correction as a new ADJUSTMENT entry'; END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ledger_no_update ON "LedgerEntry";
CREATE TRIGGER ledger_no_update BEFORE UPDATE OR DELETE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION ledger_immutable();

-- Backfill: every existing registration payment becomes a ledger entry (refunds become linked negative adjustments) so totals reconcile.
INSERT INTO "LedgerEntry" ("id","type","amount","previousAmount","newAmount","difference","txnRef","refType","refId","studentId","collegeId","reason","createdAt")
SELECT gen_random_uuid()::text, 'REGISTRATION_FEE', p."amount", 0, p."amount", p."amount", p."receiptNo", 'Payment', p."id", p."studentId", sp."collegeId", 'Backfilled from existing payment', COALESCE(p."paidAt", p."createdAt")
FROM "Payment" p LEFT JOIN "StudentProfile" sp ON sp."studentId" = p."studentId"
WHERE p."purpose" = 'REGISTRATION_FEE' AND p."status"::text IN ('SUCCESS','REFUNDED')
ON CONFLICT DO NOTHING;
INSERT INTO "LedgerEntry" ("id","type","amount","previousAmount","newAmount","difference","txnRef","refType","refId","studentId","collegeId","reason","adjustsEntryId","createdAt")
SELECT gen_random_uuid()::text, 'ADJUSTMENT', -p."amount", p."amount", 0, -p."amount", p."receiptNo", 'PaymentRefund', p."id", p."studentId", sp."collegeId",
  COALESCE(p."refundReason",'Refund (backfilled)'),
  (SELECT l."id" FROM "LedgerEntry" l WHERE l."type" = 'REGISTRATION_FEE' AND l."refType" = 'Payment' AND l."refId" = p."id"),
  COALESCE(p."refundedAt", p."createdAt")
FROM "Payment" p LEFT JOIN "StudentProfile" sp ON sp."studentId" = p."studentId"
WHERE p."purpose" = 'REGISTRATION_FEE' AND p."status"::text = 'REFUNDED'
ON CONFLICT DO NOTHING;

-- New permissions (granted by the Super Admin from the Staff page)
INSERT INTO "Permission" ("code","description") VALUES
  ('payments.verify','Verify QR registration payments, scholarship receipts and manage the payment QR'),
  ('finance.audit','View the financial audit ledger and audit reports'),
  ('documents.manage','Manage Important Documents & Instructions and the All Student Documents section')
ON CONFLICT ("code") DO NOTHING;

-- Existing Admin accounts (e.g. the Central Admin) keep working immediately: grant them the new permissions.
-- The Super Admin can revoke any of them from the Staff page.
INSERT INTO "UserPermission" ("userId","permissionId")
SELECT u."id", p."id" FROM "User" u JOIN "Role" r ON r."id" = u."roleId" CROSS JOIN "Permission" p
WHERE r."name"::text = 'ADMIN' AND p."code" IN ('payments.verify','finance.audit','documents.manage')
ON CONFLICT DO NOTHING;
