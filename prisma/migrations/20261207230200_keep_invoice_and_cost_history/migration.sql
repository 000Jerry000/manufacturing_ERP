-- 請求書に印刷した得意先と自社の情報を、請求に残す。発行済みの分は、いまのマスタの内容を写す
ALTER TABLE "invoices"
  ADD COLUMN "customer_name" VARCHAR(100),
  ADD COLUMN "customer_postal_code" VARCHAR(8),
  ADD COLUMN "customer_address" VARCHAR(200),
  ADD COLUMN "issuer_name" VARCHAR(100),
  ADD COLUMN "issuer_postal_code" VARCHAR(8),
  ADD COLUMN "issuer_address" VARCHAR(200),
  ADD COLUMN "issuer_phone" VARCHAR(20),
  ADD COLUMN "issuer_fax" VARCHAR(20) NOT NULL DEFAULT '',
  ADD COLUMN "issuer_registration_number" VARCHAR(14),
  ADD COLUMN "bank_account" VARCHAR(250) NOT NULL DEFAULT '';
UPDATE "invoices" i SET
  "customer_name" = c."name",
  "customer_postal_code" = c."postal_code",
  "customer_address" = c."address",
  "issuer_name" = s."name",
  "issuer_postal_code" = s."postal_code",
  "issuer_address" = s."address",
  "issuer_phone" = s."phone",
  "issuer_fax" = s."fax",
  "issuer_registration_number" = s."invoice_registration_number",
  "bank_account" = CASE WHEN s."bank_name" = '' THEN ''
    ELSE concat_ws(' ', s."bank_name", s."bank_branch", s."bank_account_type", s."bank_account_number", s."bank_account_holder") END
FROM "customers" c, "company_settings" s
WHERE c."id" = i."customer_id" AND s."id" = 1;
ALTER TABLE "invoices"
  ALTER COLUMN "customer_name" SET NOT NULL,
  ALTER COLUMN "customer_postal_code" SET NOT NULL,
  ALTER COLUMN "customer_address" SET NOT NULL,
  ALTER COLUMN "issuer_name" SET NOT NULL,
  ALTER COLUMN "issuer_postal_code" SET NOT NULL,
  ALTER COLUMN "issuer_address" SET NOT NULL,
  ALTER COLUMN "issuer_phone" SET NOT NULL,
  ALTER COLUMN "issuer_registration_number" SET NOT NULL;

CREATE TABLE "invoice_lines" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "sale_type" "SaleType" NOT NULL,
    "sales_date" DATE NOT NULL,
    "shipment_number" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "specification" VARCHAR(100) NOT NULL DEFAULT '',
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "tax_rate" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);
INSERT INTO "invoice_lines" (
  "id", "invoice_id", "line_number", "sale_line_id", "sale_type", "sales_date", "shipment_number",
  "name", "specification", "quantity", "unit", "unit_price", "amount", "tax_rate", "created_at"
)
SELECT gen_random_uuid(), i."id",
  row_number() OVER (PARTITION BY i."id" ORDER BY s."sales_date", s."number", l."line_number"),
  l."id", s."type", s."sales_date", sh."number",
  l."name", l."specification", l."quantity", l."unit", l."unit_price", l."amount", l."tax_rate", i."created_at"
FROM "invoices" i
JOIN "invoice_sales" x ON x."invoice_id" = i."id"
JOIN "sales" s ON s."id" = x."sale_id"
JOIN "shipments" sh ON sh."id" = s."shipment_id"
JOIN "sale_lines" l ON l."sale_id" = s."id";
CREATE UNIQUE INDEX "invoice_lines_invoice_id_line_number_key" ON "invoice_lines"("invoice_id", "line_number");
CREATE INDEX "invoice_lines_sale_line_id_idx" ON "invoice_lines"("sale_line_id");
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_sale_line_id_fkey" FOREIGN KEY ("sale_line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 完成か中止のときの実際原価を残す
CREATE TABLE "production_costs" (
    "id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "material_cost" DECIMAL(14,0) NOT NULL,
    "labor_cost" DECIMAL(14,0) NOT NULL,
    "overhead_cost" DECIMAL(14,0) NOT NULL,
    "outsourcing_cost" DECIMAL(14,0) NOT NULL,
    "total_cost" DECIMAL(14,0) NOT NULL,
    "completed_quantity" DECIMAL(14,3) NOT NULL,
    "standard_cost" DECIMAL(14,2) NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3) NOT NULL,
    "confirmed_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "production_costs_pkey" PRIMARY KEY ("id")
);
-- 完成か中止のあとは材料、作業、外注の記録を変えられないため、いま集計しても確定時と同じ金額になる
INSERT INTO "production_costs" (
  "id", "production_order_id", "material_cost", "labor_cost", "overhead_cost", "outsourcing_cost", "total_cost",
  "completed_quantity", "standard_cost", "confirmed_at", "updated_at"
)
SELECT gen_random_uuid(), c."id", c."material", c."labor", c."overhead", c."outsourcing",
  c."material" + c."labor" + c."overhead" + c."outsourcing",
  c."completed_quantity", c."standard_cost", c."confirmed_at", CURRENT_TIMESTAMP
FROM (
  SELECT o."id", o."completed_quantity", COALESCE(o."completed_at", o."updated_at") AS "confirmed_at",
    COALESCE((
      SELECT m."unit_cost" FROM "stock_movements" m
      WHERE m."production_order_id" = o."id" AND m."type" = 'PRODUCTION' AND m."reverses_id" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "stock_movements" r WHERE r."reverses_id" = m."id")
      LIMIT 1
    ), i."standard_cost") AS "standard_cost",
    ROUND(COALESCE((
      SELECT -SUM(m."amount") FROM "stock_movements" m
      WHERE m."production_order_id" = o."id" AND m."type" IN ('ISSUE', 'RETURN')
    ), 0)) AS "material",
    ROUND(COALESCE((
      SELECT SUM(l."labor_cost") FROM "work_logs" l
      JOIN "production_order_operations" op ON op."id" = l."operation_id"
      WHERE op."production_order_id" = o."id" AND l."cancelled_at" IS NULL
    ), 0)) AS "labor",
    ROUND(COALESCE((
      SELECT SUM(l."overhead_cost") FROM "work_logs" l
      JOIN "production_order_operations" op ON op."id" = l."operation_id"
      WHERE op."production_order_id" = o."id" AND l."cancelled_at" IS NULL
    ), 0)) AS "overhead",
    ROUND(COALESCE((
      SELECT SUM(rl."amount") FROM "goods_receipt_lines" rl
      JOIN "goods_receipts" r ON r."id" = rl."goods_receipt_id" AND r."cancelled_at" IS NULL
      JOIN "purchase_order_lines" pl ON pl."id" = rl."purchase_order_line_id"
      JOIN "production_order_operations" op ON op."id" = pl."operation_id"
      WHERE op."production_order_id" = o."id"
    ), 0)) AS "outsourcing"
  FROM "production_orders" o JOIN "items" i ON i."id" = o."item_id"
  WHERE o."status" = 'COMPLETED' OR (o."status" = 'CANCELLED' AND o."started_at" IS NOT NULL)
) c;
CREATE INDEX "production_costs_production_order_id_idx" ON "production_costs"("production_order_id");
CREATE INDEX "production_costs_confirmed_at_idx" ON "production_costs"("confirmed_at");
ALTER TABLE "production_costs" ADD CONSTRAINT "production_costs_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "production_costs" ADD CONSTRAINT "production_costs_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_values" CHECK ("line_number" > 0 AND "tax_rate" IN (0, 8, 10));
ALTER TABLE "production_costs" ADD CONSTRAINT "production_costs_values" CHECK (
  "total_cost" = "material_cost" + "labor_cost" + "overhead_cost" + "outsourcing_cost" AND "completed_quantity" >= 0
);
-- 有効な原価は、製造指示ごとに 1 つ
CREATE UNIQUE INDEX "production_costs_active_key" ON "production_costs"("production_order_id") WHERE "cancelled_at" IS NULL;

-- 発行した請求書の明細と税額は、変更も削除も認めない
CREATE TRIGGER "invoice_lines_append_only" BEFORE UPDATE OR DELETE ON "invoice_lines"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "invoice_taxes_append_only" BEFORE UPDATE OR DELETE ON "invoice_taxes"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
-- 請求は、入金済の金額と取消の情報だけを変えられる
CREATE TRIGGER "invoices_not_deleted" BEFORE DELETE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "invoices_issued_values" BEFORE UPDATE ON "invoices"
  FOR EACH ROW WHEN (
    (to_jsonb(OLD) - ARRAY['paid_amount', 'cancelled_at', 'cancelled_by_id', 'cancel_reason', 'version', 'updated_at'])
    IS DISTINCT FROM
    (to_jsonb(NEW) - ARRAY['paid_amount', 'cancelled_at', 'cancelled_by_id', 'cancel_reason', 'version', 'updated_at'])
  ) EXECUTE FUNCTION "reject_posted_change"();
-- 確定した原価は、1 回だけ取り消せる
CREATE TRIGGER "production_costs_not_deleted" BEFORE DELETE ON "production_costs"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "production_costs_confirmed_values" BEFORE UPDATE ON "production_costs"
  FOR EACH ROW WHEN (
    OLD."cancelled_at" IS NOT NULL
    OR (to_jsonb(OLD) - ARRAY['cancelled_at', 'updated_at']) IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['cancelled_at', 'updated_at'])
  ) EXECUTE FUNCTION "reject_posted_change"();
