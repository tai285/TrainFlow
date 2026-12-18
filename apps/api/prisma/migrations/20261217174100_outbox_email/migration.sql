-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'DISPATCHED', 'PROCESSED', 'FAILED');

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_log" (
    "id" UUID NOT NULL,
    "outbox_event_id" UUID NOT NULL,
    "to_address" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "transport" TEXT NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "outbox_events_status_available_at_idx" ON "outbox_events"("status", "available_at");

-- CreateIndex
CREATE UNIQUE INDEX "email_log_outbox_event_id_key" ON "email_log"("outbox_event_id");

-- CreateIndex
CREATE INDEX "email_log_to_address_sent_at_idx" ON "email_log"("to_address", "sent_at");

-- AddForeignKey
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_outbox_event_id_fkey" FOREIGN KEY ("outbox_event_id") REFERENCES "outbox_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guard rails the ORM cannot express.
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_attempts_chk" CHECK ("attempts" >= 0);
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_subject_chk" CHECK (char_length("subject") BETWEEN 1 AND 300);
-- Sent mail is a record of what happened: never edited or deleted.
CREATE FUNCTION email_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'email_log is append-only'; END $$;
CREATE TRIGGER email_log_immutable_trg BEFORE UPDATE OR DELETE ON "email_log" FOR EACH ROW EXECUTE FUNCTION email_log_immutable();
