-- CreateIndex
CREATE INDEX "Payment_studentId_status_idx" ON "Payment"("studentId", "status");

-- CreateIndex
CREATE INDEX "Payment_status_paidAt_idx" ON "Payment"("status", "paidAt");

-- CreateIndex
CREATE INDEX "ScholarshipApplication_studentId_status_idx" ON "ScholarshipApplication"("studentId", "status");

-- CreateIndex
CREATE INDEX "ScholarshipVerification_status_createdAt_idx" ON "ScholarshipVerification"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Student_status_deletedAt_idx" ON "Student"("status", "deletedAt");

-- CreateIndex
CREATE INDEX "Student_createdAt_deletedAt_idx" ON "Student"("createdAt", "deletedAt");

-- CreateIndex
CREATE INDEX "UploadedDocument_verificationStatus_deletedAt_idx" ON "UploadedDocument"("verificationStatus", "deletedAt");
