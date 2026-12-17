-- College role + agreement details (upgrade for databases created with 0001_init)
ALTER TYPE "RoleName" ADD VALUE IF NOT EXISTS 'COLLEGE';
ALTER TABLE "College" ADD COLUMN IF NOT EXISTS "contactPerson" TEXT;
ALTER TABLE "College" ADD COLUMN IF NOT EXISTS "contactEmail" TEXT;
ALTER TABLE "College" ADD COLUMN IF NOT EXISTS "contactPhone" TEXT;
ALTER TABLE "College" ADD COLUMN IF NOT EXISTS "agreementDate" DATE;
