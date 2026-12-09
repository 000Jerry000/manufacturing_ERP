-- 購買依頼。必要な部署が依頼し、承認されたものを仕入先ごとの発注にまとめる
CREATE TYPE "PurchaseRequestStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'CLOSED', 'CANCELLED');
CREATE TYPE "PurchaseRequestSource" AS ENUM ('MANUAL', 'REORDER');

CREATE TABLE "purchase_requests" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "source" "PurchaseRequestSource" NOT NULL DEFAULT 'MANUAL',
    "request_date" DATE NOT NULL,
    "department_id" UUID,
    "purpose" VARCHAR(200) NOT NULL,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "total_amount" DECIMAL(14,0) NOT NULL,
    "status" "PurchaseRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "requested_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "close_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "purchase_request_lines" (
    "id" UUID NOT NULL,
    "purchase_request_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "item_id" UUID,
    "name" VARCHAR(100) NOT NULL,
    "specification" VARCHAR(100) NOT NULL DEFAULT '',
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "desired_date" DATE NOT NULL,
    "supplier_id" UUID,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_request_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "purchase_requests_number_key" ON "purchase_requests"("number");
CREATE INDEX "purchase_requests_status_request_date_idx" ON "purchase_requests"("status", "request_date" DESC);
CREATE INDEX "purchase_requests_department_id_idx" ON "purchase_requests"("department_id");
CREATE INDEX "purchase_request_lines_item_id_idx" ON "purchase_request_lines"("item_id");
CREATE INDEX "purchase_request_lines_supplier_id_idx" ON "purchase_request_lines"("supplier_id");
CREATE UNIQUE INDEX "purchase_request_lines_purchase_request_id_line_number_key" ON "purchase_request_lines"("purchase_request_id", "line_number");
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "purchase_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 発注の明細から、元の購買依頼をたどれるようにする
ALTER TABLE "purchase_order_lines" ADD COLUMN "request_line_id" UUID;
CREATE INDEX "purchase_order_lines_request_line_id_idx" ON "purchase_order_lines"("request_line_id");
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_request_line_id_fkey" FOREIGN KEY ("request_line_id") REFERENCES "purchase_request_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 発注点。登録済みの材料は、これまでの手配の基準だった安全在庫を引き継ぐ
ALTER TABLE "materials" ADD COLUMN "reorder_point" DECIMAL(14,3) NOT NULL DEFAULT 0;
UPDATE "materials" m SET "reorder_point" = i."safety_stock" FROM "items" i WHERE i."id" = m."item_id";

-- 仕入先の評価の基準
ALTER TABLE "company_settings" ADD COLUMN "supplier_defect_limit" DECIMAL(5,2) NOT NULL DEFAULT 2,
ADD COLUMN "supplier_on_time_target" DECIMAL(5,2) NOT NULL DEFAULT 95;

-- 仕入先への返品
ALTER TYPE "StockMovementType" ADD VALUE 'PURCHASE_RETURN';

CREATE TABLE "purchase_returns" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "goods_receipt_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "return_date" DATE NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "is_replacement" BOOLEAN NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "purchase_return_lines" (
    "id" UUID NOT NULL,
    "purchase_return_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "goods_receipt_line_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_return_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "purchase_returns_number_key" ON "purchase_returns"("number");
CREATE INDEX "purchase_returns_goods_receipt_id_idx" ON "purchase_returns"("goods_receipt_id");
CREATE INDEX "purchase_returns_supplier_id_return_date_idx" ON "purchase_returns"("supplier_id", "return_date" DESC);
CREATE INDEX "purchase_returns_return_date_idx" ON "purchase_returns"("return_date" DESC);
CREATE INDEX "purchase_returns_warehouse_id_idx" ON "purchase_returns"("warehouse_id");
CREATE INDEX "purchase_return_lines_goods_receipt_line_id_idx" ON "purchase_return_lines"("goods_receipt_line_id");
CREATE UNIQUE INDEX "purchase_return_lines_purchase_return_id_line_number_key" ON "purchase_return_lines"("purchase_return_id", "line_number");
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_goods_receipt_id_fkey" FOREIGN KEY ("goods_receipt_id") REFERENCES "goods_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_purchase_return_id_fkey" FOREIGN KEY ("purchase_return_id") REFERENCES "purchase_returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_goods_receipt_line_id_fkey" FOREIGN KEY ("goods_receipt_line_id") REFERENCES "goods_receipt_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 倉庫の中の置き場(棚番)
CREATE TABLE "storage_locations" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "storage_locations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "item_locations" (
    "item_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "item_locations_pkey" PRIMARY KEY ("item_id","warehouse_id")
);

CREATE UNIQUE INDEX "storage_locations_warehouse_id_code_key" ON "storage_locations"("warehouse_id", "code");
CREATE UNIQUE INDEX "storage_locations_id_warehouse_id_key" ON "storage_locations"("id", "warehouse_id");
CREATE INDEX "item_locations_location_id_idx" ON "item_locations"("location_id");
ALTER TABLE "storage_locations" ADD CONSTRAINT "storage_locations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "item_locations" ADD CONSTRAINT "item_locations_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "item_locations" ADD CONSTRAINT "item_locations_location_id_warehouse_id_fkey" FOREIGN KEY ("location_id", "warehouse_id") REFERENCES "storage_locations"("id", "warehouse_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 製品と半製品のロット
CREATE TABLE "lots" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "item_id" UUID NOT NULL,
    "produced_on" DATE NOT NULL,
    "production_order_id" UUID,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "lot_balances" (
    "lot_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lot_balances_pkey" PRIMARY KEY ("lot_id","warehouse_id")
);

CREATE UNIQUE INDEX "lots_number_key" ON "lots"("number");
CREATE UNIQUE INDEX "lots_production_order_id_key" ON "lots"("production_order_id");
CREATE INDEX "lots_item_id_produced_on_idx" ON "lots"("item_id", "produced_on");
CREATE INDEX "lots_produced_on_idx" ON "lots"("produced_on");
CREATE UNIQUE INDEX "lots_id_item_id_key" ON "lots"("id", "item_id");
CREATE INDEX "lot_balances_warehouse_id_idx" ON "lot_balances"("warehouse_id");
ALTER TABLE "lots" ADD CONSTRAINT "lots_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lots" ADD CONSTRAINT "lots_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lot_balances" ADD CONSTRAINT "lot_balances_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lot_balances" ADD CONSTRAINT "lot_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_movements" ADD COLUMN "lot_id" UUID,
ADD COLUMN "purchase_return_line_id" UUID;
ALTER TABLE "stocktake_lines" ADD COLUMN "lot_id" UUID,
ADD COLUMN "unit_cost" DECIMAL(14,4);

-- これまでの製品の入出庫は、どのロットのものか分からないため、品目ごとに 1 つのロットにまとめる
INSERT INTO "lots" ("id", "number", "item_id", "produced_on", "notes", "created_at", "updated_at")
SELECT gen_random_uuid(), 'L0000-' || LPAD((ROW_NUMBER() OVER (ORDER BY i."code"))::text, 4, '0'), i."id", m."first_day",
  'ロットの管理を始める前の在庫', m."first_at", CURRENT_TIMESTAMP
FROM (
  SELECT "item_id", MIN("moved_on") AS "first_day", MIN("created_at") AS "first_at" FROM "stock_movements" GROUP BY 1
) m JOIN "items" i ON i."id" = m."item_id" AND i."type" = 'PRODUCT';
INSERT INTO "lot_balances" ("lot_id", "warehouse_id", "quantity", "created_at", "updated_at")
SELECT l."id", b."warehouse_id", b."quantity", b."created_at", b."updated_at"
FROM "stock_balances" b JOIN "lots" l ON l."item_id" = b."item_id";
ALTER TABLE "stock_movements" DISABLE TRIGGER "stock_movements_append_only";
UPDATE "stock_movements" m SET "lot_id" = l."id" FROM "lots" l WHERE l."item_id" = m."item_id";
ALTER TABLE "stock_movements" ENABLE TRIGGER "stock_movements_append_only";
-- 進めている棚卸も、そのまま承認できるようにする
UPDATE "stocktake_lines" s SET "lot_id" = l."id" FROM "lots" l WHERE l."item_id" = s."item_id";
-- 確定した棚卸の評価単価。差異のあった行は記録した単価、差異のない行は現在の単価にする
UPDATE "stocktake_lines" s SET "unit_cost" = COALESCE(
  (SELECT m."unit_cost" FROM "stock_movements" m WHERE m."stocktake_line_id" = s."id"),
  NULLIF((SELECT c."average_cost" FROM "item_stocks" c WHERE c."item_id" = s."item_id"), 0),
  (SELECT i."standard_cost" FROM "items" i WHERE i."id" = s."item_id")
) FROM "stocktakes" t WHERE t."id" = s."stocktake_id" AND t."status" = 'APPROVED';

DROP INDEX "stocktake_lines_stocktake_id_item_id_key";
CREATE INDEX "stock_movements_purchase_return_line_id_idx" ON "stock_movements"("purchase_return_line_id");
CREATE INDEX "stock_movements_lot_id_idx" ON "stock_movements"("lot_id");
CREATE INDEX "stocktake_lines_lot_id_idx" ON "stocktake_lines"("lot_id");
CREATE UNIQUE INDEX "stocktake_lines_stocktake_id_item_id_lot_id_key" ON "stocktake_lines"("stocktake_id", "item_id", "lot_id");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_lot_id_fkey" FOREIGN KEY ("lot_id", "item_id") REFERENCES "lots"("id", "item_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_purchase_return_line_id_fkey" FOREIGN KEY ("purchase_return_line_id") REFERENCES "purchase_return_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_lot_id_fkey" FOREIGN KEY ("lot_id", "item_id") REFERENCES "lots"("id", "item_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_values" CHECK ("quantity" > 0 AND "unit_price" >= 0);
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_values" CHECK ("quantity" > 0 AND "unit_price" >= 0);
ALTER TABLE "materials" ADD CONSTRAINT "materials_reorder_point" CHECK ("reorder_point" >= 0);
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_supplier_targets" CHECK (
  "supplier_on_time_target" BETWEEN 0 AND 100 AND "supplier_defect_limit" BETWEEN 0 AND 100
);
ALTER TABLE "lot_balances" ADD CONSTRAINT "lot_balances_not_negative" CHECK ("quantity" >= 0);
-- ロットのない行は、棚卸の中で品目ごとに 1 つまで
CREATE UNIQUE INDEX "stocktake_lines_without_lot" ON "stocktake_lines"("stocktake_id", "item_id") WHERE "lot_id" IS NULL;

-- 製品の入出庫には必ずロットを付け、材料には付けない
CREATE FUNCTION "assert_movement_lot"() RETURNS trigger AS $$
BEGIN
  IF (NEW."lot_id" IS NOT NULL) <> ((SELECT "type" FROM "items" WHERE "id" = NEW."item_id") = 'PRODUCT') THEN
    RAISE EXCEPTION '製品の入出庫には、ロットが必要です。材料には付けられません(品目 %)', NEW."item_id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "stock_movements_lot" BEFORE INSERT ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION "assert_movement_lot"();

-- ロットの在庫数も、必ず入出庫の台帳の合計と一致する
CREATE FUNCTION "assert_lot_matches_ledger"() RETURNS trigger AS $$
DECLARE
  target uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."lot_id" ELSE NEW."lot_id" END;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM (SELECT "warehouse_id", SUM("quantity") AS "quantity" FROM "stock_movements" WHERE "lot_id" = target GROUP BY 1) m
    FULL JOIN (SELECT "warehouse_id", "quantity" FROM "lot_balances" WHERE "lot_id" = target) b USING ("warehouse_id")
    WHERE COALESCE(m."quantity", 0) <> COALESCE(b."quantity", 0)
  ) THEN
    RAISE EXCEPTION 'ロットの在庫数が入出庫の台帳と一致しません(ロット %)', target;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "stock_movements_match_lots" AFTER INSERT ON "stock_movements"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."lot_id" IS NOT NULL) EXECUTE FUNCTION "assert_lot_matches_ledger"();
CREATE CONSTRAINT TRIGGER "lot_balances_match_ledger" AFTER INSERT OR UPDATE OR DELETE ON "lot_balances"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "assert_lot_matches_ledger"();

-- 購買依頼の権限。既にあるロールにも、初期の内容と同じ権限を付ける
INSERT INTO "permissions" ("id", "code", "module", "action", "name", "sort_order", "updated_at")
SELECT gen_random_uuid(), v.*, CURRENT_TIMESTAMP FROM (VALUES
  ('purchaseRequests.view', 'purchaseRequests', 'view', '購買依頼(参照)', 312),
  ('purchaseRequests.edit', 'purchaseRequests', 'edit', '購買依頼(登録・更新)', 314),
  ('purchaseRequests.approve', 'purchaseRequests', 'approve', '購買依頼(承認)', 316)
) AS v;
INSERT INTO "role_permissions" ("role_id", "permission")
SELECT r."id", v."permission" FROM (VALUES
  ('MANAGEMENT', 'purchaseRequests.view'), ('MANAGEMENT', 'purchaseRequests.approve'),
  ('PRODUCTION_MANAGER', 'purchaseRequests.view'), ('PRODUCTION_MANAGER', 'purchaseRequests.edit'),
  ('PURCHASING', 'purchaseRequests.view'), ('PURCHASING', 'purchaseRequests.edit'), ('PURCHASING', 'purchaseRequests.approve'),
  ('WAREHOUSE', 'purchaseRequests.view'), ('WAREHOUSE', 'purchaseRequests.edit'),
  ('ACCOUNTING', 'purchaseRequests.view')
) AS v("code", "permission") JOIN "roles" r ON r."code"::text = v."code";
