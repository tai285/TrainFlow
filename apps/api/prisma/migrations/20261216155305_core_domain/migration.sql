-- CreateEnum
CREATE TYPE "CourseStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TrainerStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ParticipantStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "DeliveryMode" AS ENUM ('IN_PERSON', 'ONLINE');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('DRAFT', 'OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EnrolmentStatus" AS ENUM ('CONFIRMED', 'WAITLISTED', 'CANCELLED', 'COMPLETED');

-- CreateTable
CREATE TABLE "course_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" UUID NOT NULL,
    "description" TEXT,
    "objectives" TEXT,
    "duration_days" INTEGER NOT NULL,
    "fee_sen" INTEGER NOT NULL,
    "min_participants" INTEGER NOT NULL DEFAULT 1,
    "max_participants" INTEGER NOT NULL,
    "status" "CourseStatus" NOT NULL DEFAULT 'ACTIVE',
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trainers" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "expertise" TEXT[],
    "qualifications" TEXT,
    "daily_rate_sen" INTEGER NOT NULL DEFAULT 0,
    "status" "TrainerStatus" NOT NULL DEFAULT 'ACTIVE',
    "user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "trainers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trainer_unavailability" (
    "id" UUID NOT NULL,
    "trainer_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trainer_unavailability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "participants" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "company_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "job_title" TEXT,
    "department" TEXT,
    "status" "ParticipantStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_sessions" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "course_id" UUID NOT NULL,
    "company_id" UUID,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "delivery_mode" "DeliveryMode" NOT NULL DEFAULT 'IN_PERSON',
    "venue" TEXT,
    "online_url" TEXT,
    "capacity" INTEGER NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "training_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trainer_assignments" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "trainer_id" UUID NOT NULL,
    "fee_sen" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trainer_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrolments" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "session_id" UUID NOT NULL,
    "participant_id" UUID NOT NULL,
    "status" "EnrolmentStatus" NOT NULL,
    "created_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "enrolments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_categories_name_key" ON "course_categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "courses_reference_key" ON "courses"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "courses_code_key" ON "courses"("code");

-- CreateIndex
CREATE INDEX "courses_category_id_idx" ON "courses"("category_id");

-- CreateIndex
CREATE INDEX "courses_status_idx" ON "courses"("status");

-- CreateIndex
CREATE UNIQUE INDEX "trainers_reference_key" ON "trainers"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "trainers_email_key" ON "trainers"("email");

-- CreateIndex
CREATE UNIQUE INDEX "trainers_user_id_key" ON "trainers"("user_id");

-- CreateIndex
CREATE INDEX "trainer_unavailability_trainer_id_starts_on_ends_on_idx" ON "trainer_unavailability"("trainer_id", "starts_on", "ends_on");

-- CreateIndex
CREATE UNIQUE INDEX "participants_reference_key" ON "participants"("reference");

-- CreateIndex
CREATE INDEX "participants_company_id_idx" ON "participants"("company_id");

-- CreateIndex
CREATE INDEX "participants_full_name_idx" ON "participants"("full_name");

-- CreateIndex
CREATE UNIQUE INDEX "training_sessions_reference_key" ON "training_sessions"("reference");

-- CreateIndex
CREATE INDEX "training_sessions_course_id_idx" ON "training_sessions"("course_id");

-- CreateIndex
CREATE INDEX "training_sessions_starts_at_idx" ON "training_sessions"("starts_at");

-- CreateIndex
CREATE INDEX "training_sessions_status_idx" ON "training_sessions"("status");

-- CreateIndex
CREATE INDEX "trainer_assignments_trainer_id_idx" ON "trainer_assignments"("trainer_id");

-- CreateIndex
CREATE UNIQUE INDEX "trainer_assignments_session_id_trainer_id_key" ON "trainer_assignments"("session_id", "trainer_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrolments_reference_key" ON "enrolments"("reference");

-- CreateIndex
CREATE INDEX "enrolments_session_id_status_idx" ON "enrolments"("session_id", "status");

-- CreateIndex
CREATE INDEX "enrolments_participant_id_idx" ON "enrolments"("participant_id");

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "course_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trainers" ADD CONSTRAINT "trainers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trainer_unavailability" ADD CONSTRAINT "trainer_unavailability_trainer_id_fkey" FOREIGN KEY ("trainer_id") REFERENCES "trainers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participants" ADD CONSTRAINT "participants_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_sessions" ADD CONSTRAINT "training_sessions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_sessions" ADD CONSTRAINT "training_sessions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trainer_assignments" ADD CONSTRAINT "trainer_assignments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "training_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trainer_assignments" ADD CONSTRAINT "trainer_assignments_trainer_id_fkey" FOREIGN KEY ("trainer_id") REFERENCES "trainers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "training_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "participants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written additions: references, data-quality checks, business invariants
-- ---------------------------------------------------------------------------

CREATE SEQUENCE participant_ref_seq START 1;
CREATE SEQUENCE course_ref_seq START 1;
CREATE SEQUENCE trainer_ref_seq START 1;
CREATE SEQUENCE session_ref_seq START 1;
CREATE SEQUENCE enrolment_ref_seq START 1;

ALTER TABLE "participants"
  ADD CONSTRAINT participants_reference_format CHECK ("reference" ~ '^PAR-[0-9]{6,}$'),
  ADD CONSTRAINT participants_name_not_blank CHECK (char_length(btrim("full_name")) > 0);
-- Same person cannot be registered twice with the same email (case-insensitive).
CREATE UNIQUE INDEX participants_email_lower_idx ON "participants"(lower("email")) WHERE "email" IS NOT NULL;

ALTER TABLE "courses"
  ADD CONSTRAINT courses_reference_format CHECK ("reference" ~ '^CRS-[0-9]{6,}$'),
  ADD CONSTRAINT courses_fee_non_negative CHECK ("fee_sen" >= 0),
  ADD CONSTRAINT courses_duration_positive CHECK ("duration_days" >= 1),
  ADD CONSTRAINT courses_participant_limits CHECK ("min_participants" >= 1 AND "max_participants" >= "min_participants"),
  ADD CONSTRAINT courses_archive_consistency CHECK (("status" = 'ARCHIVED') = ("archived_at" IS NOT NULL));

ALTER TABLE "trainers"
  ADD CONSTRAINT trainers_reference_format CHECK ("reference" ~ '^TRN-[0-9]{6,}$'),
  ADD CONSTRAINT trainers_rate_non_negative CHECK ("daily_rate_sen" >= 0);

ALTER TABLE "trainer_unavailability"
  ADD CONSTRAINT trainer_unavailability_range CHECK ("ends_on" >= "starts_on");

ALTER TABLE "trainer_assignments"
  ADD CONSTRAINT trainer_assignments_fee_non_negative CHECK ("fee_sen" >= 0);

ALTER TABLE "training_sessions"
  ADD CONSTRAINT sessions_reference_format CHECK ("reference" ~ '^SES-[0-9]{6,}$'),
  ADD CONSTRAINT sessions_valid_dates CHECK ("ends_at" > "starts_at"),
  ADD CONSTRAINT sessions_capacity_positive CHECK ("capacity" >= 1);

ALTER TABLE "enrolments"
  ADD CONSTRAINT enrolments_reference_format CHECK ("reference" ~ '^ENR-[0-9]{6,}$'),
  ADD CONSTRAINT enrolments_cancel_consistency CHECK (("status" = 'CANCELLED') = ("cancelled_at" IS NOT NULL));

-- Rule 2: one ACTIVE enrolment per participant per session. Cancelled rows stay as history.
CREATE UNIQUE INDEX enrolments_one_active_idx ON "enrolments"("session_id", "participant_id") WHERE "status" <> 'CANCELLED';
