-- 工程ごとの見積計算、見積から指示書への引き継ぎ、在庫や承認を省いた業務の進め方、2 種類の注文書

-- AlterTable
ALTER TABLE "company_settings" ADD COLUMN     "links_attendance" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "links_inventory" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "quotation_profit_rate" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "requires_final_inspection" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "requires_purchase_approval" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "requires_quotation_approval" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "uses_flow_menu" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "processes" ADD COLUMN     "quote_rate" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "production_orders" ADD COLUMN     "has_own_steps" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "links_inventory" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "production_order_id" UUID,
ADD COLUMN     "supplied_items" VARCHAR(500) NOT NULL DEFAULT '',
ADD COLUMN     "work_instructions" VARCHAR(1000) NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "quotation_lines" ADD COLUMN     "material_unit_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "profit_rate" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sales_order_lines" ADD COLUMN     "quotation_line_id" UUID;

-- AlterTable
ALTER TABLE "sales_orders" ADD COLUMN     "links_inventory" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "quotation_processes" (
    "id" UUID NOT NULL,
    "quotation_line_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "process_id" UUID NOT NULL,
    "is_outsourced" BOOLEAN NOT NULL,
    "supplier_id" UUID,
    "setup_minutes" DECIMAL(8,1) NOT NULL DEFAULT 0,
    "run_minutes" DECIMAL(10,3) NOT NULL DEFAULT 0,
    "hourly_rate" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "outsource_unit_price" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "outsource_days" INTEGER NOT NULL DEFAULT 0,
    "amount" DECIMAL(14,0) NOT NULL,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quotation_processes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quotation_processes_process_id_idx" ON "quotation_processes"("process_id");

-- CreateIndex
CREATE INDEX "quotation_processes_supplier_id_idx" ON "quotation_processes"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "quotation_processes_quotation_line_id_sequence_key" ON "quotation_processes"("quotation_line_id", "sequence");

-- CreateIndex
CREATE INDEX "purchase_orders_production_order_id_idx" ON "purchase_orders"("production_order_id");

-- CreateIndex
CREATE INDEX "sales_order_lines_quotation_line_id_idx" ON "sales_order_lines"("quotation_line_id");

-- AddForeignKey
ALTER TABLE "quotation_processes" ADD CONSTRAINT "quotation_processes_quotation_line_id_fkey" FOREIGN KEY ("quotation_line_id") REFERENCES "quotation_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_processes" ADD CONSTRAINT "quotation_processes_process_id_fkey" FOREIGN KEY ("process_id") REFERENCES "processes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_processes" ADD CONSTRAINT "quotation_processes_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_quotation_line_id_fkey" FOREIGN KEY ("quotation_line_id") REFERENCES "quotation_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 見積に使う時間単価が決まるまでの初期値として、いまの原価の単価(労務費と経費)を 100 円単位に切り上げて入れる
UPDATE "processes" p SET "quote_rate" = CEIL((r."labor_rate" + r."overhead_rate") / 100) * 100
FROM (
  SELECT DISTINCT ON ("process_id") "process_id", "labor_rate", "overhead_rate"
  FROM "process_rates" ORDER BY "process_id", "effective_from" DESC
) r
WHERE r."process_id" = p."id" AND NOT p."is_outsourced";

ALTER TABLE "processes" ADD CONSTRAINT "processes_quote_rate" CHECK ("quote_rate" >= 0);
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_calculation" CHECK (
  "material_unit_cost" >= 0 AND "profit_rate" >= 0
);
-- 社内の工程は時間と時間単価で、外注する工程は単価で計算する
ALTER TABLE "quotation_processes" ADD CONSTRAINT "quotation_processes_values" CHECK (
  "sequence" > 0 AND "setup_minutes" >= 0 AND "run_minutes" >= 0 AND "hourly_rate" >= 0
  AND "outsource_unit_price" >= 0 AND "outsource_days" >= 0 AND "amount" >= 0
  AND CASE WHEN "is_outsourced"
    THEN "setup_minutes" = 0 AND "run_minutes" = 0 AND "hourly_rate" = 0
    ELSE "supplier_id" IS NULL AND "outsource_unit_price" = 0 AND "outsource_days" = 0 END
);
-- 在庫を動かす製造では、使った部材と合格数を最終検査の承認で確定するため、最終検査は省けない
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_flow" CHECK (
  "quotation_profit_rate" BETWEEN 0 AND 500 AND ("requires_final_inspection" OR NOT "links_inventory")
);
