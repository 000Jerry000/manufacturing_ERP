-- 差し戻されたまま、まだ申請し直していない見積
UPDATE "quotations" SET "status" = 'REJECTED' WHERE "status" = 'DRAFT' AND "rejection_reason" <> '';

-- 明細ごとの値引率。受注の率を売上と請求に写し、あとで受注やマスタを変えても金額の根拠が残るようにする
ALTER TABLE "quotation_lines" ADD COLUMN "discount_rate" DECIMAL(5,2) NOT NULL DEFAULT 0;
ALTER TABLE "sales_order_lines" ADD COLUMN "discount_rate" DECIMAL(5,2) NOT NULL DEFAULT 0;
ALTER TABLE "sale_lines" ADD COLUMN "discount_rate" DECIMAL(5,2) NOT NULL DEFAULT 0;
ALTER TABLE "invoice_lines" ADD COLUMN "discount_rate" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- 都度請求
CREATE TYPE "BillingType" AS ENUM ('CLOSING', 'INDIVIDUAL');
ALTER TABLE "invoices" ADD COLUMN "billing_type" "BillingType" NOT NULL DEFAULT 'CLOSING';


-- Prisma のスキーマでは表現できない制約

ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_discount" CHECK ("discount_rate" BETWEEN 0 AND 100);
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_discount" CHECK ("discount_rate" BETWEEN 0 AND 100);
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_discount" CHECK ("discount_rate" BETWEEN 0 AND 100);
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_discount" CHECK ("discount_rate" BETWEEN 0 AND 100);

-- 都度請求は、請求日を締日とみなし、当日払いも認める。前回までの未入金は載せない
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_values";
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_values" CHECK (
  "total_amount" = "subtotal" + "tax_amount" AND "total_amount" >= 0 AND "carried_over" >= 0
  AND CASE "billing_type"
    WHEN 'CLOSING' THEN "issue_date" >= "closing_date" AND "due_date" > "closing_date"
    ELSE "issue_date" = "closing_date" AND "due_date" >= "issue_date" AND "carried_over" = 0
  END
);

-- 同じ締日の請求を二重に作らない。都度請求は、同じ日に何件でも作れる
DROP INDEX "invoices_one_per_closing";
CREATE UNIQUE INDEX "invoices_one_per_closing" ON "invoices"("customer_id", "closing_date")
  WHERE "cancelled_at" IS NULL AND "billing_type" = 'CLOSING';
