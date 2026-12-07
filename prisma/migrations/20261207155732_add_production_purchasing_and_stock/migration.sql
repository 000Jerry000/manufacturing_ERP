-- CreateEnum
CREATE TYPE "ProductionOrderStatus" AS ENUM ('PLANNED', 'RELEASED', 'IN_PROGRESS', 'INSPECTION', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProductionPriority" AS ENUM ('NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "OperationStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "PurchaseOrderType" AS ENUM ('MATERIAL', 'SUBCONTRACT');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'PENDING', 'ORDERED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('OPENING', 'RECEIPT', 'ISSUE', 'RETURN', 'PRODUCTION', 'SHIPMENT', 'TRANSFER', 'ADJUSTMENT', 'STOCKTAKE');

-- AlterTable
ALTER TABLE "sales_order_lines" ADD COLUMN     "from_stock" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "processes" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "is_outsourced" BOOLEAN NOT NULL DEFAULT false,
    "supplier_id" UUID,
    "labor_rate" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "overhead_rate" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "daily_capacity_minutes" INTEGER NOT NULL DEFAULT 480,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "processes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routing_steps" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "process_id" UUID NOT NULL,
    "setup_minutes" DECIMAL(8,1) NOT NULL DEFAULT 0,
    "run_minutes" DECIMAL(10,3) NOT NULL DEFAULT 0,
    "outsource_unit_price" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "outsource_days" INTEGER NOT NULL DEFAULT 0,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',

    CONSTRAINT "routing_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_days" (
    "date" DATE NOT NULL,
    "is_working" BOOLEAN NOT NULL,
    "name" VARCHAR(50) NOT NULL,

    CONSTRAINT "calendar_days_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "production_orders" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "sales_order_line_id" UUID,
    "status" "ProductionOrderStatus" NOT NULL DEFAULT 'PLANNED',
    "priority" "ProductionPriority" NOT NULL DEFAULT 'NORMAL',
    "planned_start" DATE NOT NULL,
    "planned_end" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "planned_material_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "planned_labor_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "planned_overhead_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "planned_outsourcing_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "released_at" TIMESTAMPTZ(3),
    "released_by_id" UUID,
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "completed_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "production_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_order_materials" (
    "id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "required_quantity" DECIMAL(14,3) NOT NULL,
    "issued_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "standard_cost" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "production_order_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_order_operations" (
    "id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "process_id" UUID NOT NULL,
    "is_outsourced" BOOLEAN NOT NULL,
    "supplier_id" UUID,
    "planned_minutes" DECIMAL(12,1) NOT NULL,
    "labor_rate" DECIMAL(10,2) NOT NULL,
    "overhead_rate" DECIMAL(10,2) NOT NULL,
    "outsource_unit_price" DECIMAL(14,2) NOT NULL,
    "planned_days" INTEGER NOT NULL,
    "planned_start" DATE NOT NULL,
    "planned_end" DATE NOT NULL,
    "status" "OperationStatus" NOT NULL DEFAULT 'PENDING',
    "good_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "defect_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "notes" VARCHAR(200) NOT NULL DEFAULT '',

    CONSTRAINT "production_order_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "type" "PurchaseOrderType" NOT NULL DEFAULT 'MATERIAL',
    "supplier_id" UUID NOT NULL,
    "order_date" DATE NOT NULL,
    "delivery_place" VARCHAR(200) NOT NULL DEFAULT '',
    "subtotal" DECIMAL(14,0) NOT NULL,
    "tax_amount" DECIMAL(14,0) NOT NULL,
    "total_amount" DECIMAL(14,0) NOT NULL,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "internal_notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "requested_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "close_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" UUID NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "item_id" UUID,
    "operation_id" UUID,
    "name" VARCHAR(100) NOT NULL,
    "specification" VARCHAR(100) NOT NULL DEFAULT '',
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "tax_rate" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "received_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipts" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "receipt_date" DATE NOT NULL,
    "delivery_note_number" VARCHAR(50) NOT NULL DEFAULT '',
    "amount" DECIMAL(14,0) NOT NULL,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt_lines" (
    "id" UUID NOT NULL,
    "goods_receipt_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "purchase_order_line_id" UUID NOT NULL,
    "delivered_quantity" DECIMAL(14,3) NOT NULL,
    "rejected_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "accepted_quantity" DECIMAL(14,3) NOT NULL,
    "reject_reason" VARCHAR(200) NOT NULL DEFAULT '',
    "unit_price" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,

    CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "default_item_type" "ItemType",
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_stocks" (
    "item_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "average_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "item_stocks_pkey" PRIMARY KEY ("item_id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "item_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("item_id","warehouse_id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "item_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "moved_on" DATE NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "balance_after" DECIMAL(14,3) NOT NULL,
    "reason" VARCHAR(200) NOT NULL DEFAULT '',
    "goods_receipt_line_id" UUID,
    "production_order_id" UUID,
    "reverses_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "processes_code_key" ON "processes"("code");

-- CreateIndex
CREATE INDEX "processes_supplier_id_idx" ON "processes"("supplier_id");

-- CreateIndex
CREATE INDEX "routing_steps_process_id_idx" ON "routing_steps"("process_id");

-- CreateIndex
CREATE UNIQUE INDEX "routing_steps_product_id_sequence_key" ON "routing_steps"("product_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "production_orders_number_key" ON "production_orders"("number");

-- CreateIndex
CREATE INDEX "production_orders_status_planned_start_idx" ON "production_orders"("status", "planned_start");

-- CreateIndex
CREATE INDEX "production_orders_item_id_idx" ON "production_orders"("item_id");

-- CreateIndex
CREATE INDEX "production_orders_sales_order_line_id_idx" ON "production_orders"("sales_order_line_id");

-- CreateIndex
CREATE INDEX "production_order_materials_item_id_idx" ON "production_order_materials"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_order_materials_production_order_id_item_id_key" ON "production_order_materials"("production_order_id", "item_id");

-- CreateIndex
CREATE INDEX "production_order_operations_process_id_planned_start_idx" ON "production_order_operations"("process_id", "planned_start");

-- CreateIndex
CREATE UNIQUE INDEX "production_order_operations_production_order_id_sequence_key" ON "production_order_operations"("production_order_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_number_key" ON "purchase_orders"("number");

-- CreateIndex
CREATE INDEX "purchase_orders_supplier_id_order_date_idx" ON "purchase_orders"("supplier_id", "order_date" DESC);

-- CreateIndex
CREATE INDEX "purchase_orders_status_order_date_idx" ON "purchase_orders"("status", "order_date" DESC);

-- CreateIndex
CREATE INDEX "purchase_order_lines_item_id_idx" ON "purchase_order_lines"("item_id");

-- CreateIndex
CREATE INDEX "purchase_order_lines_operation_id_idx" ON "purchase_order_lines"("operation_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_lines_purchase_order_id_line_number_key" ON "purchase_order_lines"("purchase_order_id", "line_number");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_number_key" ON "goods_receipts"("number");

-- CreateIndex
CREATE INDEX "goods_receipts_purchase_order_id_idx" ON "goods_receipts"("purchase_order_id");

-- CreateIndex
CREATE INDEX "goods_receipts_supplier_id_receipt_date_idx" ON "goods_receipts"("supplier_id", "receipt_date" DESC);

-- CreateIndex
CREATE INDEX "goods_receipts_receipt_date_idx" ON "goods_receipts"("receipt_date" DESC);

-- CreateIndex
CREATE INDEX "goods_receipt_lines_purchase_order_line_id_idx" ON "goods_receipt_lines"("purchase_order_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipt_lines_goods_receipt_id_line_number_key" ON "goods_receipt_lines"("goods_receipt_id", "line_number");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_default_item_type_key" ON "warehouses"("default_item_type");

-- CreateIndex
CREATE INDEX "stock_balances_warehouse_id_idx" ON "stock_balances"("warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_reverses_id_key" ON "stock_movements"("reverses_id");

-- CreateIndex
CREATE INDEX "stock_movements_item_id_moved_on_id_idx" ON "stock_movements"("item_id", "moved_on" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "stock_movements_moved_on_id_idx" ON "stock_movements"("moved_on" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "stock_movements_production_order_id_idx" ON "stock_movements"("production_order_id");

-- CreateIndex
CREATE INDEX "stock_movements_goods_receipt_line_id_idx" ON "stock_movements"("goods_receipt_line_id");

-- AddForeignKey
ALTER TABLE "processes" ADD CONSTRAINT "processes_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_steps" ADD CONSTRAINT "routing_steps_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("item_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_steps" ADD CONSTRAINT "routing_steps_process_id_fkey" FOREIGN KEY ("process_id") REFERENCES "processes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_sales_order_line_id_fkey" FOREIGN KEY ("sales_order_line_id") REFERENCES "sales_order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_released_by_id_fkey" FOREIGN KEY ("released_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_materials" ADD CONSTRAINT "production_order_materials_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_materials" ADD CONSTRAINT "production_order_materials_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_operations" ADD CONSTRAINT "production_order_operations_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_operations" ADD CONSTRAINT "production_order_operations_process_id_fkey" FOREIGN KEY ("process_id") REFERENCES "processes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_operations" ADD CONSTRAINT "production_order_operations_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "production_order_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_goods_receipt_id_fkey" FOREIGN KEY ("goods_receipt_id") REFERENCES "goods_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_purchase_order_line_id_fkey" FOREIGN KEY ("purchase_order_line_id") REFERENCES "purchase_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_stocks" ADD CONSTRAINT "item_stocks_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_goods_receipt_line_id_fkey" FOREIGN KEY ("goods_receipt_line_id") REFERENCES "goods_receipt_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "processes" ADD CONSTRAINT "processes_values" CHECK (
  "labor_rate" >= 0 AND "overhead_rate" >= 0 AND "daily_capacity_minutes" > 0
);
ALTER TABLE "routing_steps" ADD CONSTRAINT "routing_steps_values" CHECK (
  "setup_minutes" >= 0 AND "run_minutes" >= 0 AND "outsource_unit_price" >= 0 AND "outsource_days" >= 0
);
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_values" CHECK (
  "quantity" > 0 AND "completed_quantity" >= 0 AND "planned_end" >= "planned_start"
);
ALTER TABLE "production_order_materials" ADD CONSTRAINT "production_order_materials_values" CHECK (
  "required_quantity" >= 0 AND "issued_quantity" >= 0
);
ALTER TABLE "production_order_operations" ADD CONSTRAINT "production_order_operations_values" CHECK (
  "planned_minutes" >= 0 AND "good_quantity" >= 0 AND "defect_quantity" >= 0
  AND "planned_days" > 0 AND "planned_end" >= "planned_start"
);
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_values" CHECK (
  "quantity" > 0 AND "unit_price" >= 0 AND "tax_rate" IN (0, 8, 10)
);
-- 発注数を超える受け入れを防ぐ
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_received" CHECK (
  "received_quantity" >= 0 AND "received_quantity" <= "quantity"
);
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_values" CHECK (
  "delivered_quantity" > 0 AND "rejected_quantity" >= 0 AND "accepted_quantity" >= 0
  AND "delivered_quantity" = "rejected_quantity" + "accepted_quantity"
);
-- 在庫をマイナスにしない
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_not_negative" CHECK ("quantity" >= 0);
ALTER TABLE "item_stocks" ADD CONSTRAINT "item_stocks_not_negative" CHECK ("quantity" >= 0 AND "average_cost" >= 0);
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_values" CHECK (
  "quantity" <> 0 AND "unit_cost" >= 0 AND "balance_after" >= 0
);

-- 入出庫の台帳は、登録後の変更と削除を認めない
CREATE FUNCTION "reject_stock_movement_change"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '入出庫の記録は変更・削除できません';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "stock_movements_append_only"
  BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION "reject_stock_movement_change"();
