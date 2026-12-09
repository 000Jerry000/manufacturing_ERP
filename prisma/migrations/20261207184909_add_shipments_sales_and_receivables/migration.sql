-- CreateEnum
CREATE TYPE "SaleType" AS ENUM ('SALE', 'RETURN', 'DISCOUNT');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('TRANSFER', 'ELECTRONIC_CLAIM', 'CHECK', 'CASH');

-- CreateEnum
CREATE TYPE "ReceivableEntryType" AS ENUM ('INVOICE', 'PAYMENT', 'FEE');

-- AlterEnum
ALTER TYPE "StockMovementType" ADD VALUE 'SALES_RETURN';

-- AlterTable
ALTER TABLE "sales_orders" ADD COLUMN     "close_reason" VARCHAR(500) NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "sale_line_id" UUID,
ADD COLUMN     "shipment_line_id" UUID;

-- CreateTable
CREATE TABLE "shipments" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "sales_order_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "shipped_on" DATE NOT NULL,
    "delivery_place" VARCHAR(200) NOT NULL DEFAULT '',
    "carrier" VARCHAR(50) NOT NULL DEFAULT '',
    "tracking_number" VARCHAR(50) NOT NULL DEFAULT '',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "recognition" "SalesRecognition" NOT NULL,
    "accepted_on" DATE,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_lines" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "sales_order_line_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "shipment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "type" "SaleType" NOT NULL,
    "customer_id" UUID NOT NULL,
    "sales_order_id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "original_id" UUID,
    "reverses_id" UUID,
    "sales_date" DATE NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "cost" DECIMAL(16,2) NOT NULL,
    "reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lines" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "shipment_line_id" UUID,
    "item_id" UUID,
    "name" VARCHAR(100) NOT NULL,
    "specification" VARCHAR(100) NOT NULL DEFAULT '',
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "tax_rate" INTEGER NOT NULL,
    "cost" DECIMAL(16,2) NOT NULL,

    CONSTRAINT "sale_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "customer_id" UUID NOT NULL,
    "closing_date" DATE NOT NULL,
    "issue_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "tax_rounding" "TaxRounding" NOT NULL,
    "subtotal" DECIMAL(14,0) NOT NULL,
    "tax_amount" DECIMAL(14,0) NOT NULL,
    "total_amount" DECIMAL(14,0) NOT NULL,
    "paid_amount" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "carried_over" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_taxes" (
    "invoice_id" UUID NOT NULL,
    "tax_rate" INTEGER NOT NULL,
    "taxable_amount" DECIMAL(14,0) NOT NULL,
    "tax_amount" DECIMAL(14,0) NOT NULL,

    CONSTRAINT "invoice_taxes_pkey" PRIMARY KEY ("invoice_id","tax_rate")
);

-- CreateTable
CREATE TABLE "invoice_sales" (
    "invoice_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "invoice_sales_pkey" PRIMARY KEY ("invoice_id","sale_id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "customer_id" UUID NOT NULL,
    "received_on" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "fee_amount" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "allocated_amount" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "payer_name" VARCHAR(100) NOT NULL DEFAULT '',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receivable_entries" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "type" "ReceivableEntryType" NOT NULL,
    "entry_date" DATE NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "invoice_id" UUID,
    "payment_id" UUID,
    "reverses_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receivable_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shipments_number_key" ON "shipments"("number");

-- CreateIndex
CREATE INDEX "shipments_sales_order_id_idx" ON "shipments"("sales_order_id");

-- CreateIndex
CREATE INDEX "shipments_customer_id_shipped_on_idx" ON "shipments"("customer_id", "shipped_on" DESC);

-- CreateIndex
CREATE INDEX "shipments_shipped_on_idx" ON "shipments"("shipped_on" DESC);

-- CreateIndex
CREATE INDEX "shipment_lines_sales_order_line_id_idx" ON "shipment_lines"("sales_order_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "shipment_lines_shipment_id_line_number_key" ON "shipment_lines"("shipment_id", "line_number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_number_key" ON "sales"("number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_reverses_id_key" ON "sales"("reverses_id");

-- CreateIndex
CREATE INDEX "sales_customer_id_sales_date_idx" ON "sales"("customer_id", "sales_date" DESC);

-- CreateIndex
CREATE INDEX "sales_sales_date_id_idx" ON "sales"("sales_date" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "sales_sales_order_id_idx" ON "sales"("sales_order_id");

-- CreateIndex
CREATE INDEX "sales_shipment_id_idx" ON "sales"("shipment_id");

-- CreateIndex
CREATE INDEX "sales_original_id_idx" ON "sales"("original_id");

-- CreateIndex
CREATE INDEX "sale_lines_item_id_idx" ON "sale_lines"("item_id");

-- CreateIndex
CREATE INDEX "sale_lines_shipment_line_id_idx" ON "sale_lines"("shipment_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lines_sale_id_line_number_key" ON "sale_lines"("sale_id", "line_number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");

-- CreateIndex
CREATE INDEX "invoices_customer_id_closing_date_idx" ON "invoices"("customer_id", "closing_date" DESC);

-- CreateIndex
CREATE INDEX "invoices_closing_date_idx" ON "invoices"("closing_date" DESC);

-- CreateIndex
CREATE INDEX "invoices_due_date_idx" ON "invoices"("due_date");

-- CreateIndex
CREATE INDEX "invoice_sales_sale_id_idx" ON "invoice_sales"("sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_number_key" ON "payments"("number");

-- CreateIndex
CREATE INDEX "payments_customer_id_received_on_idx" ON "payments"("customer_id", "received_on" DESC);

-- CreateIndex
CREATE INDEX "payments_received_on_idx" ON "payments"("received_on" DESC);

-- CreateIndex
CREATE INDEX "payment_allocations_payment_id_idx" ON "payment_allocations"("payment_id");

-- CreateIndex
CREATE INDEX "payment_allocations_invoice_id_idx" ON "payment_allocations"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "receivable_entries_reverses_id_key" ON "receivable_entries"("reverses_id");

-- CreateIndex
CREATE INDEX "receivable_entries_customer_id_entry_date_id_idx" ON "receivable_entries"("customer_id", "entry_date", "id");

-- CreateIndex
CREATE INDEX "receivable_entries_invoice_id_idx" ON "receivable_entries"("invoice_id");

-- CreateIndex
CREATE INDEX "receivable_entries_payment_id_idx" ON "receivable_entries"("payment_id");

-- CreateIndex
CREATE INDEX "stock_movements_shipment_line_id_idx" ON "stock_movements"("shipment_line_id");

-- CreateIndex
CREATE INDEX "stock_movements_sale_line_id_idx" ON "stock_movements"("sale_line_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_shipment_line_id_fkey" FOREIGN KEY ("shipment_line_id") REFERENCES "shipment_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_sale_line_id_fkey" FOREIGN KEY ("sale_line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_lines" ADD CONSTRAINT "shipment_lines_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_lines" ADD CONSTRAINT "shipment_lines_sales_order_line_id_fkey" FOREIGN KEY ("sales_order_line_id") REFERENCES "sales_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_original_id_fkey" FOREIGN KEY ("original_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_shipment_line_id_fkey" FOREIGN KEY ("shipment_line_id") REFERENCES "shipment_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_taxes" ADD CONSTRAINT "invoice_taxes_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_sales" ADD CONSTRAINT "invoice_sales_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_sales" ADD CONSTRAINT "invoice_sales_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable_entries" ADD CONSTRAINT "receivable_entries_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable_entries" ADD CONSTRAINT "receivable_entries_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable_entries" ADD CONSTRAINT "receivable_entries_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable_entries" ADD CONSTRAINT "receivable_entries_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "receivable_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable_entries" ADD CONSTRAINT "receivable_entries_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Prisma のスキーマでは表現できない制約
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_acceptance" CHECK (
  "accepted_on" IS NULL OR ("recognition" = 'ACCEPTANCE' AND "accepted_on" >= "shipped_on")
);
ALTER TABLE "shipment_lines" ADD CONSTRAINT "shipment_lines_quantity" CHECK ("quantity" > 0);

-- 売上は正、返品と値引は負。取消はその反対
ALTER TABLE "sales" ADD CONSTRAINT "sales_sign" CHECK (
  CASE WHEN ("type" = 'SALE') = ("reverses_id" IS NULL) THEN "amount" >= 0 ELSE "amount" <= 0 END
);
-- 返品と値引には、対象の売上がある
ALTER TABLE "sales" ADD CONSTRAINT "sales_original" CHECK (("type" = 'SALE') = ("original_id" IS NULL));
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_values" CHECK ("unit_price" >= 0 AND "tax_rate" IN (0, 8, 10));

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_values" CHECK (
  "total_amount" = "subtotal" + "tax_amount" AND "total_amount" >= 0 AND "carried_over" >= 0
  AND "issue_date" >= "closing_date" AND "due_date" > "closing_date"
);
-- 請求額を超える消込を防ぐ
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_paid" CHECK ("paid_amount" >= 0 AND "paid_amount" <= "total_amount");
-- 同じ締日の請求を二重に作らない
CREATE UNIQUE INDEX "invoices_one_per_closing" ON "invoices"("customer_id", "closing_date") WHERE "cancelled_at" IS NULL;
-- 同じ売上を二重に請求しない
CREATE UNIQUE INDEX "invoice_sales_one_active" ON "invoice_sales"("sale_id") WHERE "is_active";

ALTER TABLE "payments" ADD CONSTRAINT "payments_values" CHECK (
  "amount" > 0 AND "fee_amount" >= 0
  AND "allocated_amount" >= 0 AND "allocated_amount" <= "amount" + "fee_amount"
);
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_amount" CHECK ("amount" > 0);
ALTER TABLE "receivable_entries" ADD CONSTRAINT "receivable_entries_values" CHECK (
  "amount" <> 0
  AND CASE WHEN "type" = 'INVOICE' THEN "invoice_id" IS NOT NULL AND "payment_id" IS NULL
    ELSE "invoice_id" IS NULL AND "payment_id" IS NOT NULL END
);

-- 売上と売掛金の台帳は、登録後の変更と削除を認めない
CREATE FUNCTION "reject_posted_change"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '登録済みの記録(%)は変更・削除できません', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "sales_append_only" BEFORE UPDATE OR DELETE ON "sales"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "sale_lines_append_only" BEFORE UPDATE OR DELETE ON "sale_lines"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "receivable_entries_append_only" BEFORE UPDATE OR DELETE ON "receivable_entries"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
