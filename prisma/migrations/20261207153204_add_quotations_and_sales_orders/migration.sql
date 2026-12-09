-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'SUBMITTED', 'ORDERED', 'LOST');

-- CreateEnum
CREATE TYPE "SalesOrderStatus" AS ENUM ('DRAFT', 'PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "quotations" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "customer_id" UUID NOT NULL,
    "sales_rep_id" UUID,
    "subject" VARCHAR(100) NOT NULL,
    "inquiry_date" DATE,
    "inquiry_notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "issue_date" DATE NOT NULL,
    "valid_until" DATE NOT NULL,
    "delivery_terms" VARCHAR(100) NOT NULL DEFAULT '',
    "delivery_place" VARCHAR(200) NOT NULL DEFAULT '',
    "payment_terms" VARCHAR(100) NOT NULL DEFAULT '',
    "tax_rounding" "TaxRounding" NOT NULL,
    "subtotal" DECIMAL(14,0) NOT NULL,
    "tax_amount" DECIMAL(14,0) NOT NULL,
    "total_amount" DECIMAL(14,0) NOT NULL,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "internal_notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "status" "QuotationStatus" NOT NULL DEFAULT 'DRAFT',
    "submitted_on" DATE,
    "lost_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "requested_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotation_lines" (
    "id" UUID NOT NULL,
    "quotation_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "item_id" UUID,
    "name" VARCHAR(100) NOT NULL,
    "specification" VARCHAR(100) NOT NULL DEFAULT '',
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "tax_rate" INTEGER NOT NULL,
    "standard_cost" DECIMAL(14,2),
    "notes" VARCHAR(200) NOT NULL DEFAULT '',

    CONSTRAINT "quotation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "customer_id" UUID NOT NULL,
    "quotation_id" UUID,
    "customer_order_number" VARCHAR(50) NOT NULL DEFAULT '',
    "sales_rep_id" UUID,
    "subject" VARCHAR(100) NOT NULL,
    "order_date" DATE NOT NULL,
    "delivery_place" VARCHAR(200) NOT NULL DEFAULT '',
    "tax_rounding" "TaxRounding" NOT NULL,
    "subtotal" DECIMAL(14,0) NOT NULL,
    "tax_amount" DECIMAL(14,0) NOT NULL,
    "total_amount" DECIMAL(14,0) NOT NULL,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "internal_notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "status" "SalesOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "confirmed_at" TIMESTAMPTZ(3),
    "requested_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_lines" (
    "id" UUID NOT NULL,
    "sales_order_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "specification" VARCHAR(100) NOT NULL DEFAULT '',
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "tax_rate" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "shipped_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',

    CONSTRAINT "sales_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quotations_number_key" ON "quotations"("number");

-- CreateIndex
CREATE INDEX "quotations_customer_id_issue_date_idx" ON "quotations"("customer_id", "issue_date" DESC);

-- CreateIndex
CREATE INDEX "quotations_status_issue_date_idx" ON "quotations"("status", "issue_date" DESC);

-- CreateIndex
CREATE INDEX "quotation_lines_item_id_idx" ON "quotation_lines"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "quotation_lines_quotation_id_line_number_key" ON "quotation_lines"("quotation_id", "line_number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_number_key" ON "sales_orders"("number");

-- CreateIndex
CREATE INDEX "sales_orders_customer_id_order_date_idx" ON "sales_orders"("customer_id", "order_date" DESC);

-- CreateIndex
CREATE INDEX "sales_orders_status_order_date_idx" ON "sales_orders"("status", "order_date" DESC);

-- CreateIndex
CREATE INDEX "sales_orders_quotation_id_idx" ON "sales_orders"("quotation_id");

-- CreateIndex
CREATE INDEX "sales_order_lines_item_id_idx" ON "sales_order_lines"("item_id");

-- CreateIndex
CREATE INDEX "sales_order_lines_due_date_idx" ON "sales_order_lines"("due_date");

-- CreateIndex
CREATE UNIQUE INDEX "sales_order_lines_sales_order_id_line_number_key" ON "sales_order_lines"("sales_order_id", "line_number");

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_sales_rep_id_fkey" FOREIGN KEY ("sales_rep_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_sales_rep_id_fkey" FOREIGN KEY ("sales_rep_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_valid_until" CHECK ("valid_until" >= "issue_date");
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_values" CHECK (
  "quantity" > 0 AND "unit_price" >= 0 AND "tax_rate" IN (0, 8, 10)
);
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_values" CHECK (
  "quantity" > 0 AND "unit_price" >= 0 AND "tax_rate" IN (0, 8, 10)
);
-- 受注数を超える出荷を防ぐ
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_shipped" CHECK (
  "shipped_quantity" >= 0 AND "shipped_quantity" <= "quantity"
);
