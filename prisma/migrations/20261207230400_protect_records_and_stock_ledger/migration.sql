-- 明細などに登録日時と更新日時を加える。登録済みの行は、伝票の日時を引き継ぐ
DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT * FROM (VALUES
      ('quotation_lines', 'quotations', 'quotation_id'),
      ('sales_order_lines', 'sales_orders', 'sales_order_id'),
      ('production_order_materials', 'production_orders', 'production_order_id'),
      ('production_order_operations', 'production_orders', 'production_order_id'),
      ('purchase_order_lines', 'purchase_orders', 'purchase_order_id'),
      ('goods_receipt_lines', 'goods_receipts', 'goods_receipt_id'),
      ('inspection_measurements', 'inspections', 'inspection_id'),
      ('inspection_defects', 'inspections', 'inspection_id'),
      ('shipment_lines', 'shipments', 'shipment_id'),
      ('stocktake_lines', 'stocktakes', 'stocktake_id'),
      ('invoice_sales', 'invoices', 'invoice_id')
    ) AS v(child, parent, key)
  LOOP
    EXECUTE format(
      'ALTER TABLE %I ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, ADD COLUMN "updated_at" TIMESTAMPTZ(3)',
      target.child
    );
    EXECUTE format(
      'UPDATE %I c SET "created_at" = p."created_at", "updated_at" = p."updated_at" FROM %I p WHERE p."id" = c.%I',
      target.child, target.parent, target.key
    );
    EXECUTE format('ALTER TABLE %I ALTER COLUMN "updated_at" SET NOT NULL', target.child);
  END LOOP;
END $$;

-- 追記専用の表には、登録日時だけを加える。移行のあいだだけトリガーを止める
ALTER TABLE "sale_lines" ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "sale_lines" DISABLE TRIGGER "sale_lines_append_only";
UPDATE "sale_lines" l SET "created_at" = s."created_at" FROM "sales" s WHERE s."id" = l."sale_id";
ALTER TABLE "sale_lines" ENABLE TRIGGER "sale_lines_append_only";
ALTER TABLE "invoice_taxes" ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "invoice_taxes" DISABLE TRIGGER "invoice_taxes_append_only";
UPDATE "invoice_taxes" t SET "created_at" = i."created_at" FROM "invoices" i WHERE i."id" = t."invoice_id";
ALTER TABLE "invoice_taxes" ENABLE TRIGGER "invoice_taxes_append_only";

ALTER TABLE "notifications" ADD COLUMN "updated_at" TIMESTAMPTZ(3);
UPDATE "notifications" SET "updated_at" = COALESCE("read_at", "created_at");
ALTER TABLE "notifications" ALTER COLUMN "updated_at" SET NOT NULL;
-- カレンダーは、登録した日時が残っていないため移行した日時にする
ALTER TABLE "calendar_days"
  ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "calendar_days" ALTER COLUMN "updated_at" DROP DEFAULT;
-- 在庫の残高は、台帳の最初と最後の行の日時にする
ALTER TABLE "item_stocks" ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "item_stocks" s SET "created_at" = m."first"
FROM (SELECT "item_id", MIN("created_at") AS "first" FROM "stock_movements" GROUP BY 1) m WHERE m."item_id" = s."item_id";
ALTER TABLE "stock_balances"
  ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "stock_balances" b SET "created_at" = m."first", "updated_at" = m."last"
FROM (
  SELECT "item_id", "warehouse_id", MIN("created_at") AS "first", MAX("created_at") AS "last"
  FROM "stock_movements" GROUP BY 1, 2
) m WHERE m."item_id" = b."item_id" AND m."warehouse_id" = b."warehouse_id";
ALTER TABLE "stock_balances" ALTER COLUMN "updated_at" DROP DEFAULT;

-- 伝票と在庫の行は、親の行を消しても一緒に消えないようにする。下書きを消すときは、サービスが明細から順に消す
ALTER TABLE "quotation_lines" DROP CONSTRAINT "quotation_lines_quotation_id_fkey",
  ADD CONSTRAINT "quotation_lines_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sales_order_lines" DROP CONSTRAINT "sales_order_lines_sales_order_id_fkey",
  ADD CONSTRAINT "sales_order_lines_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "production_order_materials" DROP CONSTRAINT "production_order_materials_production_order_id_fkey",
  ADD CONSTRAINT "production_order_materials_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "production_order_operations" DROP CONSTRAINT "production_order_operations_production_order_id_fkey",
  ADD CONSTRAINT "production_order_operations_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_order_lines" DROP CONSTRAINT "purchase_order_lines_purchase_order_id_fkey",
  ADD CONSTRAINT "purchase_order_lines_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "goods_receipt_lines" DROP CONSTRAINT "goods_receipt_lines_goods_receipt_id_fkey",
  ADD CONSTRAINT "goods_receipt_lines_goods_receipt_id_fkey" FOREIGN KEY ("goods_receipt_id") REFERENCES "goods_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspection_measurements" DROP CONSTRAINT "inspection_measurements_inspection_id_fkey",
  ADD CONSTRAINT "inspection_measurements_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspection_defects" DROP CONSTRAINT "inspection_defects_inspection_id_fkey",
  ADD CONSTRAINT "inspection_defects_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stocktake_lines" DROP CONSTRAINT "stocktake_lines_stocktake_id_fkey",
  ADD CONSTRAINT "stocktake_lines_stocktake_id_fkey" FOREIGN KEY ("stocktake_id") REFERENCES "stocktakes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "item_stocks" DROP CONSTRAINT "item_stocks_item_id_fkey",
  ADD CONSTRAINT "item_stocks_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_balances" DROP CONSTRAINT "stock_balances_item_id_fkey",
  ADD CONSTRAINT "stock_balances_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 担当者や倉庫での検索と、マスタを消すときの参照の確認に使う
CREATE INDEX "quotations_sales_rep_id_idx" ON "quotations"("sales_rep_id");
CREATE INDEX "sales_orders_sales_rep_id_idx" ON "sales_orders"("sales_rep_id");
CREATE INDEX "production_order_operations_supplier_id_idx" ON "production_order_operations"("supplier_id");
CREATE INDEX "goods_receipts_warehouse_id_idx" ON "goods_receipts"("warehouse_id");
CREATE INDEX "stock_movements_warehouse_id_idx" ON "stock_movements"("warehouse_id");
CREATE INDEX "inspections_warehouse_id_idx" ON "inspections"("warehouse_id");
CREATE INDEX "inspections_inspector_id_idx" ON "inspections"("inspector_id");
CREATE INDEX "shipments_warehouse_id_idx" ON "shipments"("warehouse_id");


-- Prisma のスキーマでは表現できない制約

-- 在庫数は、必ず入出庫の台帳の合計と一致する。台帳に記録せずに在庫数だけを変えると、コミットのときに取り消される
CREATE FUNCTION "assert_stock_matches_ledger"() RETURNS trigger AS $$
DECLARE
  target uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."item_id" ELSE NEW."item_id" END;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM (SELECT "warehouse_id", SUM("quantity") AS "quantity" FROM "stock_movements" WHERE "item_id" = target GROUP BY 1) m
    FULL JOIN (SELECT "warehouse_id", "quantity" FROM "stock_balances" WHERE "item_id" = target) b USING ("warehouse_id")
    WHERE COALESCE(m."quantity", 0) <> COALESCE(b."quantity", 0)
  ) OR (
    SELECT COALESCE(SUM("quantity"), 0) FROM "stock_movements" WHERE "item_id" = target
  ) <> COALESCE((SELECT "quantity" FROM "item_stocks" WHERE "item_id" = target), 0) THEN
    RAISE EXCEPTION '在庫数が入出庫の台帳と一致しません(品目 %)', target;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "stock_movements_match_balances" AFTER INSERT ON "stock_movements"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "assert_stock_matches_ledger"();
CREATE CONSTRAINT TRIGGER "stock_balances_match_ledger" AFTER INSERT OR UPDATE OR DELETE ON "stock_balances"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "assert_stock_matches_ledger"();
CREATE CONSTRAINT TRIGGER "item_stocks_match_ledger" AFTER INSERT OR UPDATE OR DELETE ON "item_stocks"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "assert_stock_matches_ledger"();
