-- CreateEnum
CREATE TYPE "WorkType" AS ENUM ('SETUP', 'RUN', 'REWORK');

-- CreateEnum
CREATE TYPE "DefectType" AS ENUM ('DIMENSION', 'APPEARANCE', 'MATERIAL', 'PROCESSING', 'OTHER');

-- CreateEnum
CREATE TYPE "InspectionType" AS ENUM ('RECEIVING', 'IN_PROCESS', 'FINAL');

-- CreateEnum
CREATE TYPE "InspectionStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'CANCELLED');

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "inspection_id" UUID;

-- CreateTable
CREATE TABLE "work_logs" (
    "id" UUID NOT NULL,
    "operation_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "work_type" "WorkType" NOT NULL,
    "work_date" DATE NOT NULL,
    "started_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "minutes" INTEGER,
    "good_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "defect_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "defect_type" "DefectType",
    "labor_rate" DECIMAL(10,2) NOT NULL,
    "overhead_rate" DECIMAL(10,2) NOT NULL,
    "labor_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "overhead_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "work_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspections" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "type" "InspectionType" NOT NULL,
    "status" "InspectionStatus" NOT NULL DEFAULT 'DRAFT',
    "item_id" UUID NOT NULL,
    "goods_receipt_line_id" UUID,
    "production_order_id" UUID,
    "operation_id" UUID,
    "warehouse_id" UUID,
    "inspection_date" DATE NOT NULL,
    "inspector_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "defect_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "requested_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_measurements" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "lower_limit" DECIMAL(12,4),
    "upper_limit" DECIMAL(12,4),
    "unit" VARCHAR(10) NOT NULL DEFAULT '',
    "measured_value" DECIMAL(12,4),
    "is_passed" BOOLEAN NOT NULL,
    "notes" VARCHAR(100) NOT NULL DEFAULT '',

    CONSTRAINT "inspection_measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_defects" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "type" "DefectType" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',

    CONSTRAINT "inspection_defects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "work_logs_operation_id_idx" ON "work_logs"("operation_id");

-- CreateIndex
CREATE INDEX "work_logs_employee_id_work_date_idx" ON "work_logs"("employee_id", "work_date" DESC);

-- CreateIndex
CREATE INDEX "work_logs_work_date_id_idx" ON "work_logs"("work_date" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "inspections_number_key" ON "inspections"("number");

-- CreateIndex
CREATE INDEX "inspections_status_inspection_date_idx" ON "inspections"("status", "inspection_date" DESC);

-- CreateIndex
CREATE INDEX "inspections_item_id_type_idx" ON "inspections"("item_id", "type");

-- CreateIndex
CREATE INDEX "inspections_production_order_id_idx" ON "inspections"("production_order_id");

-- CreateIndex
CREATE INDEX "inspections_operation_id_idx" ON "inspections"("operation_id");

-- CreateIndex
CREATE INDEX "inspections_goods_receipt_line_id_idx" ON "inspections"("goods_receipt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_measurements_inspection_id_line_number_key" ON "inspection_measurements"("inspection_id", "line_number");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_defects_inspection_id_line_number_key" ON "inspection_defects"("inspection_id", "line_number");

-- CreateIndex
CREATE INDEX "stock_movements_inspection_id_idx" ON "stock_movements"("inspection_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "production_order_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_goods_receipt_line_id_fkey" FOREIGN KEY ("goods_receipt_line_id") REFERENCES "goods_receipt_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "production_order_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_inspector_id_fkey" FOREIGN KEY ("inspector_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_measurements" ADD CONSTRAINT "inspection_measurements_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_defects" ADD CONSTRAINT "inspection_defects_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_values" CHECK (
  "good_quantity" >= 0 AND "defect_quantity" >= 0 AND "labor_rate" >= 0 AND "overhead_rate" >= 0
  AND "labor_cost" >= 0 AND "overhead_cost" >= 0
  AND ("minutes" > 0 OR ("minutes" IS NULL AND "started_at" IS NOT NULL AND "ended_at" IS NULL))
  AND ("defect_quantity" = 0 OR "defect_type" IS NOT NULL)
);
-- 1 人が同時に進められる作業は 1 つだけ
CREATE UNIQUE INDEX "work_logs_one_running_per_employee" ON "work_logs"("employee_id")
  WHERE "minutes" IS NULL AND "cancelled_at" IS NULL;

ALTER TABLE "inspections" ADD CONSTRAINT "inspections_values" CHECK (
  "quantity" >= 0 AND "defect_quantity" >= 0 AND "defect_quantity" <= "quantity"
);
-- 検査の種類と対象を一致させる
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_target" CHECK (
  CASE "type"
    WHEN 'RECEIVING' THEN "goods_receipt_line_id" IS NOT NULL AND "production_order_id" IS NULL AND "operation_id" IS NULL
    WHEN 'IN_PROCESS' THEN "goods_receipt_line_id" IS NULL AND "production_order_id" IS NOT NULL AND "operation_id" IS NOT NULL
    WHEN 'FINAL' THEN "goods_receipt_line_id" IS NULL AND "production_order_id" IS NOT NULL AND "operation_id" IS NULL
      AND "warehouse_id" IS NOT NULL
  END
);
-- 完成品を二重に入庫しないよう、最終検査は製造指示ごとに 1 件とする
CREATE UNIQUE INDEX "inspections_one_final_per_order" ON "inspections"("production_order_id")
  WHERE "type" = 'FINAL' AND "status" <> 'CANCELLED';

ALTER TABLE "inspection_measurements" ADD CONSTRAINT "inspection_measurements_limits" CHECK (
  "lower_limit" IS NULL OR "upper_limit" IS NULL OR "lower_limit" <= "upper_limit"
);
ALTER TABLE "inspection_defects" ADD CONSTRAINT "inspection_defects_quantity" CHECK ("quantity" > 0);
