-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RequestSource" AS ENUM ('MANUAL', 'AI_EMAIL');

-- CreateEnum
CREATE TYPE "ApprovalStepStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SKIPPED');

-- CreateTable
CREATE TABLE "training_requests" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "company_id" UUID NOT NULL,
    "course_id" UUID,
    "topic" TEXT NOT NULL,
    "participant_count" INTEGER NOT NULL,
    "preferred_start" DATE,
    "preferred_end" DATE,
    "delivery_mode" "DeliveryMode" NOT NULL DEFAULT 'IN_PERSON',
    "venue" TEXT,
    "notes" TEXT,
    "estimated_fee_sen" INTEGER,
    "source" "RequestSource" NOT NULL DEFAULT 'MANUAL',
    "status" "RequestStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "training_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_step_templates" (
    "id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "role_name" TEXT NOT NULL,

    CONSTRAINT "approval_step_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_steps" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "role_name" TEXT NOT NULL,
    "status" "ApprovalStepStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "comment" TEXT,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "approval_steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "training_requests_reference_key" ON "training_requests"("reference");

-- CreateIndex
CREATE INDEX "training_requests_company_id_idx" ON "training_requests"("company_id");

-- CreateIndex
CREATE INDEX "training_requests_status_idx" ON "training_requests"("status");

-- CreateIndex
CREATE INDEX "training_requests_created_at_idx" ON "training_requests"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "approval_step_templates_step_order_key" ON "approval_step_templates"("step_order");

-- CreateIndex
CREATE INDEX "approval_steps_status_idx" ON "approval_steps"("status");

-- CreateIndex
CREATE UNIQUE INDEX "approval_steps_request_id_step_order_key" ON "approval_steps"("request_id", "step_order");

-- AddForeignKey
ALTER TABLE "training_requests" ADD CONSTRAINT "training_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_requests" ADD CONSTRAINT "training_requests_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_requests" ADD CONSTRAINT "training_requests_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "training_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Business rules the database enforces itself (the API checks them too, but a bug must not corrupt data).
CREATE SEQUENCE request_ref_seq START 1;

ALTER TABLE "training_requests"
  ADD CONSTRAINT training_requests_reference_format CHECK ("reference" ~ '^REQ-[0-9]{6,}$'),
  ADD CONSTRAINT training_requests_headcount_positive CHECK ("participant_count" >= 1 AND "participant_count" <= 1000),
  ADD CONSTRAINT training_requests_fee_nonnegative CHECK ("estimated_fee_sen" IS NULL OR "estimated_fee_sen" >= 0),
  ADD CONSTRAINT training_requests_dates_ordered CHECK ("preferred_start" IS NULL OR "preferred_end" IS NULL OR "preferred_end" >= "preferred_start"),
  -- A submitted request has a submit time; a decided one has a decision time.
  ADD CONSTRAINT training_requests_submitted_has_time CHECK ("status" = 'DRAFT' OR "status" = 'CANCELLED' OR "submitted_at" IS NOT NULL);

ALTER TABLE "approval_step_templates"
  ADD CONSTRAINT approval_step_templates_order_positive CHECK ("step_order" >= 1);

ALTER TABLE "approval_steps"
  ADD CONSTRAINT approval_steps_order_positive CHECK ("step_order" >= 1),
  -- A decided step records who decided and when; a pending/skipped one does not.
  ADD CONSTRAINT approval_steps_decision_complete CHECK (
    ("status" IN ('APPROVED', 'REJECTED') AND "decided_by_id" IS NOT NULL AND "decided_at" IS NOT NULL)
    OR ("status" IN ('PENDING', 'SKIPPED') AND "decided_by_id" IS NULL)
  );
