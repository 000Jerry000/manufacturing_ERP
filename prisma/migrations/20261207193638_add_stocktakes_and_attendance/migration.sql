-- CreateEnum
CREATE TYPE "StocktakeStatus" AS ENUM ('COUNTING', 'PENDING', 'APPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AttendanceType" AS ENUM ('WORK', 'PAID_LEAVE', 'HALF_LEAVE', 'SPECIAL_LEAVE', 'ABSENCE');

-- CreateEnum
CREATE TYPE "AttendanceMonthStatus" AS ENUM ('OPEN', 'PENDING', 'APPROVED');

-- AlterTable
ALTER TABLE "company_settings" ADD COLUMN     "break_minutes" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "work_end_time" VARCHAR(5) NOT NULL DEFAULT '17:30',
ADD COLUMN     "work_start_time" VARCHAR(5) NOT NULL DEFAULT '08:30';

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "stocktake_line_id" UUID;

-- CreateTable
CREATE TABLE "stocktakes" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "count_date" DATE NOT NULL,
    "status" "StocktakeStatus" NOT NULL DEFAULT 'COUNTING',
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

    CONSTRAINT "stocktakes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stocktake_lines" (
    "id" UUID NOT NULL,
    "stocktake_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "book_quantity" DECIMAL(14,3) NOT NULL,
    "counted_quantity" DECIMAL(14,3),
    "reason" VARCHAR(200) NOT NULL DEFAULT '',
    "counted_by_id" UUID,
    "counted_at" TIMESTAMPTZ(3),

    CONSTRAINT "stocktake_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "type" "AttendanceType" NOT NULL DEFAULT 'WORK',
    "clock_in_at" TIMESTAMPTZ(3),
    "clock_out_at" TIMESTAMPTZ(3),
    "break_minutes" INTEGER NOT NULL DEFAULT 0,
    "is_manual" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_months" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "status" "AttendanceMonthStatus" NOT NULL DEFAULT 'OPEN',
    "work_days" DECIMAL(4,1) NOT NULL DEFAULT 0,
    "leave_days" DECIMAL(4,1) NOT NULL DEFAULT 0,
    "absence_days" INTEGER NOT NULL DEFAULT 0,
    "late_count" INTEGER NOT NULL DEFAULT 0,
    "worked_minutes" INTEGER NOT NULL DEFAULT 0,
    "overtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "holiday_minutes" INTEGER NOT NULL DEFAULT 0,
    "late_night_minutes" INTEGER NOT NULL DEFAULT 0,
    "requested_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_months_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stocktakes_number_key" ON "stocktakes"("number");

-- CreateIndex
CREATE INDEX "stocktakes_count_date_idx" ON "stocktakes"("count_date" DESC);

-- CreateIndex
CREATE INDEX "stocktake_lines_item_id_idx" ON "stocktake_lines"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "stocktake_lines_stocktake_id_item_id_key" ON "stocktake_lines"("stocktake_id", "item_id");

-- CreateIndex
CREATE INDEX "attendance_records_work_date_idx" ON "attendance_records"("work_date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_employee_id_work_date_key" ON "attendance_records"("employee_id", "work_date");

-- CreateIndex
CREATE INDEX "attendance_months_month_idx" ON "attendance_months"("month");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_months_employee_id_month_key" ON "attendance_months"("employee_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_stocktake_line_id_key" ON "stock_movements"("stocktake_line_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stocktake_line_id_fkey" FOREIGN KEY ("stocktake_line_id") REFERENCES "stocktake_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_stocktake_id_fkey" FOREIGN KEY ("stocktake_id") REFERENCES "stocktakes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_counted_by_id_fkey" FOREIGN KEY ("counted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_months" ADD CONSTRAINT "attendance_months_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_months" ADD CONSTRAINT "attendance_months_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_months" ADD CONSTRAINT "attendance_months_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_work_time" CHECK (
  "work_start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "work_end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  AND "work_start_time" < "work_end_time" AND "break_minutes" BETWEEN 0 AND 240
);

ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_quantity" CHECK ("book_quantity" >= 0 AND "counted_quantity" >= 0);
-- 同じ倉庫の棚卸を、同時に 2 つ進めない
CREATE UNIQUE INDEX "stocktakes_one_open" ON "stocktakes"("warehouse_id") WHERE "status" IN ('COUNTING', 'PENDING');

-- 勤務した日だけ時刻を持つ。半日の休暇は、前もって時刻なしで登録できる。退勤は出勤より後で、24 時間以内
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_times" CHECK (
  CASE "type" WHEN 'WORK' THEN "clock_in_at" IS NOT NULL WHEN 'HALF_LEAVE' THEN TRUE ELSE "clock_in_at" IS NULL END
  AND ("clock_out_at" IS NULL OR (
    "clock_in_at" IS NOT NULL AND "clock_out_at" >= "clock_in_at" AND "clock_out_at" <= "clock_in_at" + interval '24 hours'
  ))
);
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_break" CHECK ("break_minutes" BETWEEN 0 AND 480);
ALTER TABLE "attendance_months" ADD CONSTRAINT "attendance_months_month" CHECK (EXTRACT(DAY FROM "month") = 1);
