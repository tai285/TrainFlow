-- CreateEnum
CREATE TYPE "AiExtractionStatus" AS ENUM ('PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'FAILED');

-- CreateTable
CREATE TABLE "ai_extractions" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "source_text" TEXT NOT NULL,
    "extracted" JSONB,
    "issues" JSONB,
    "suggested_company_id" UUID,
    "suggested_course_id" UUID,
    "status" "AiExtractionStatus" NOT NULL,
    "request_id" UUID,
    "reject_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_extractions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_extractions_request_id_key" ON "ai_extractions"("request_id");

-- CreateIndex
CREATE INDEX "ai_extractions_status_created_at_idx" ON "ai_extractions"("status", "created_at");

-- CreateIndex
CREATE INDEX "ai_extractions_created_by_id_created_at_idx" ON "ai_extractions"("created_by_id", "created_at");

-- AddForeignKey
ALTER TABLE "ai_extractions" ADD CONSTRAINT "ai_extractions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_extractions" ADD CONSTRAINT "ai_extractions_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_extractions" ADD CONSTRAINT "ai_extractions_suggested_company_id_fkey" FOREIGN KEY ("suggested_company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_extractions" ADD CONSTRAINT "ai_extractions_suggested_course_id_fkey" FOREIGN KEY ("suggested_course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_extractions" ADD CONSTRAINT "ai_extractions_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "training_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A proposal and its outcome must tell one consistent story.
ALTER TABLE "ai_extractions" ADD CONSTRAINT "ai_extractions_state_chk" CHECK (
  ("status" = 'PENDING_REVIEW' AND "extracted" IS NOT NULL AND "request_id" IS NULL AND "decided_by_id" IS NULL)
  OR ("status" = 'FAILED' AND "extracted" IS NULL AND "issues" IS NOT NULL AND "request_id" IS NULL AND "decided_by_id" IS NULL)
  OR ("status" = 'ACCEPTED' AND "request_id" IS NOT NULL AND "decided_by_id" IS NOT NULL AND "decided_at" IS NOT NULL)
  OR ("status" = 'REJECTED' AND "request_id" IS NULL AND "decided_by_id" IS NOT NULL AND "decided_at" IS NOT NULL)
);
ALTER TABLE "ai_extractions" ADD CONSTRAINT "ai_extractions_source_len_chk" CHECK (char_length("source_text") BETWEEN 1 AND 20000);
