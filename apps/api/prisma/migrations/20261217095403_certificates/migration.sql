-- CreateEnum
CREATE TYPE "CertificateStatus" AS ENUM ('ISSUED', 'REVOKED');

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "verification_code" TEXT NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "participant_name" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "course_name" TEXT NOT NULL,
    "course_code" TEXT NOT NULL,
    "session_start" TIMESTAMPTZ(6) NOT NULL,
    "session_end" TIMESTAMPTZ(6) NOT NULL,
    "status" "CertificateStatus" NOT NULL DEFAULT 'ISSUED',
    "issued_by_id" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" UUID,
    "revoke_reason" TEXT,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "certificates_reference_key" ON "certificates"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_verification_code_key" ON "certificates"("verification_code");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_enrolment_id_key" ON "certificates"("enrolment_id");

-- CreateIndex
CREATE INDEX "certificates_session_id_idx" ON "certificates"("session_id");

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_enrolment_id_fkey" FOREIGN KEY ("enrolment_id") REFERENCES "enrolments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "training_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Human-readable references (ADR-004)
CREATE SEQUENCE certificate_ref_seq START 1;

-- Integrity rules
ALTER TABLE "certificates" ADD CONSTRAINT certificates_reference_format CHECK (reference ~ '^CER-[0-9]{6,}$');
ALTER TABLE "certificates" ADD CONSTRAINT certificates_session_dates CHECK (session_end >= session_start);
ALTER TABLE "certificates" ADD CONSTRAINT certificates_revoked_complete CHECK (
  (status = 'ISSUED' AND revoked_at IS NULL AND revoked_by_id IS NULL AND revoke_reason IS NULL)
  OR (status = 'REVOKED' AND revoked_at IS NOT NULL AND revoked_by_id IS NOT NULL AND revoke_reason IS NOT NULL)
);
