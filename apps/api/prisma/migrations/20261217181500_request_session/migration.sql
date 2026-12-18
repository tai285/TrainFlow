-- AlterTable
ALTER TABLE "training_requests" ADD COLUMN     "session_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "training_requests_session_id_key" ON "training_requests"("session_id");

-- AddForeignKey
ALTER TABLE "training_requests" ADD CONSTRAINT "training_requests_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "training_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Only an approved request can have been scheduled.
ALTER TABLE "training_requests" ADD CONSTRAINT "training_requests_session_status_chk" CHECK ("session_id" IS NULL OR "status" = 'APPROVED');
