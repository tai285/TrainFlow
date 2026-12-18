-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'CHEQUE', 'CASH', 'CARD', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('RECORDED', 'REVERSED');

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "company_id" UUID NOT NULL,
    "session_id" UUID,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "tax_rate_bp" INTEGER NOT NULL DEFAULT 0,
    "subtotal_sen" INTEGER NOT NULL DEFAULT 0,
    "tax_sen" INTEGER NOT NULL DEFAULT 0,
    "total_sen" INTEGER NOT NULL DEFAULT 0,
    "paid_sen" INTEGER NOT NULL DEFAULT 0,
    "due_date" DATE,
    "notes" TEXT,
    "issued_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_lines" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_sen" INTEGER NOT NULL,
    "amount_sen" INTEGER NOT NULL,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount_sen" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paid_on" DATE NOT NULL,
    "note" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'RECORDED',
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversed_at" TIMESTAMPTZ(6),
    "reversed_by_id" UUID,
    "reverse_reason" TEXT,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invoices_reference_key" ON "invoices"("reference");

-- CreateIndex
CREATE INDEX "invoices_company_id_idx" ON "invoices"("company_id");

-- CreateIndex
CREATE INDEX "invoices_status_idx" ON "invoices"("status");

-- CreateIndex
CREATE INDEX "invoices_session_id_idx" ON "invoices"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_lines_invoice_id_position_key" ON "invoice_lines"("invoice_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "payments_reference_key" ON "payments"("reference");

-- CreateIndex
CREATE INDEX "payments_invoice_id_idx" ON "payments"("invoice_id");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "training_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Human-readable references (ADR-004)
CREATE SEQUENCE invoice_ref_seq START 1;
CREATE SEQUENCE payment_ref_seq START 1;

-- Integrity rules: the database refuses impossible money, whatever the application does.
ALTER TABLE "invoices" ADD CONSTRAINT invoices_reference_format CHECK (reference ~ '^INV-[0-9]{6,}$');
ALTER TABLE "invoices" ADD CONSTRAINT invoices_amounts_valid CHECK (
  subtotal_sen >= 0 AND tax_sen >= 0 AND total_sen = subtotal_sen + tax_sen AND paid_sen >= 0 AND paid_sen <= total_sen
);
ALTER TABLE "invoices" ADD CONSTRAINT invoices_tax_rate CHECK (tax_rate_bp BETWEEN 0 AND 10000);
ALTER TABLE "invoices" ADD CONSTRAINT invoices_issued_has_time CHECK (status = 'DRAFT' OR status = 'VOID' OR issued_at IS NOT NULL);
ALTER TABLE "invoices" ADD CONSTRAINT invoices_void_complete CHECK (
  (status = 'VOID') = (voided_at IS NOT NULL AND void_reason IS NOT NULL)
);
ALTER TABLE "invoices" ADD CONSTRAINT invoices_paid_status CHECK (
  (status = 'PAID' AND paid_sen = total_sen AND total_sen > 0)
  OR (status = 'PARTIALLY_PAID' AND paid_sen > 0 AND paid_sen < total_sen)
  OR (status = 'ISSUED' AND paid_sen = 0)
  OR status IN ('DRAFT', 'VOID')
);
ALTER TABLE "invoice_lines" ADD CONSTRAINT invoice_lines_valid CHECK (
  quantity >= 1 AND unit_price_sen >= 0 AND amount_sen = quantity::bigint * unit_price_sen AND position >= 1
);
ALTER TABLE "payments" ADD CONSTRAINT payments_reference_format CHECK (reference ~ '^PAY-[0-9]{6,}$');
ALTER TABLE "payments" ADD CONSTRAINT payments_amount_positive CHECK (amount_sen > 0);
ALTER TABLE "payments" ADD CONSTRAINT payments_reversed_complete CHECK (
  (status = 'REVERSED') = (reversed_at IS NOT NULL AND reversed_by_id IS NOT NULL AND reverse_reason IS NOT NULL)
);

-- Payments are append-only except for being reversed: amount, invoice and date can never change.
CREATE FUNCTION payments_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payments cannot be deleted; reverse them instead';
  END IF;
  IF NEW.amount_sen <> OLD.amount_sen OR NEW.invoice_id <> OLD.invoice_id OR NEW.paid_on <> OLD.paid_on
     OR NEW.method <> OLD.method OR NEW.reference <> OLD.reference OR OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'a payment cannot be edited; reverse it instead';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER payments_guard_trg BEFORE UPDATE OR DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION payments_guard();
