-- 不良の分類。これまでの固定の種類を引き継ぎ、画面から追加や変更ができるようにする
CREATE TABLE "defect_categories" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "defect_categories_pkey" PRIMARY KEY ("id")
);

INSERT INTO "defect_categories" ("id", "code", "name", "sort_order", "updated_at")
SELECT gen_random_uuid(), v.*, CURRENT_TIMESTAMP FROM (VALUES
  ('DIMENSION', '寸法不良', 10), ('APPEARANCE', '外観不良', 20), ('MATERIAL', '材料不良', 30), ('PROCESSING', '加工ミス', 40),
  ('OTHER', 'その他', 90)
) AS v;

ALTER TABLE "work_logs" ADD COLUMN "defect_category_id" UUID;
UPDATE "work_logs" w SET "defect_category_id" = c."id" FROM "defect_categories" c WHERE c."code" = w."defect_type"::text;
ALTER TABLE "work_logs" DROP CONSTRAINT "work_logs_values", DROP COLUMN "defect_type";
ALTER TABLE "inspection_defects" ADD COLUMN "defect_category_id" UUID;
UPDATE "inspection_defects" d SET "defect_category_id" = c."id" FROM "defect_categories" c WHERE c."code" = d."type"::text;
ALTER TABLE "inspection_defects" ALTER COLUMN "defect_category_id" SET NOT NULL, DROP COLUMN "type";
DROP TYPE "DefectType";

-- 原価計算の基準と、適用する日ごとの時間単価
CREATE TYPE "LaborRateMethod" AS ENUM ('PROCESS', 'EMPLOYEE');
CREATE TYPE "OverheadMethod" AS ENUM ('PROCESS_HOUR', 'COMMON_HOUR', 'LABOR_COST', 'MATERIAL_COST');
CREATE TABLE "cost_policies" (
    "id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "labor_method" "LaborRateMethod" NOT NULL,
    "overtime_premium" DECIMAL(5,2) NOT NULL,
    "overhead_method" "OverheadMethod" NOT NULL,
    "overhead_rate" DECIMAL(10,2) NOT NULL,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cost_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "process_rates" (
    "id" UUID NOT NULL,
    "process_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "labor_rate" DECIMAL(10,2) NOT NULL,
    "overhead_rate" DECIMAL(10,2) NOT NULL,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "process_rates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "employee_rates" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "hourly_rate" DECIMAL(10,2) NOT NULL,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_rates_pkey" PRIMARY KEY ("id")
);

-- これまでの計算(工程ごとの時間単価、割増なし)と、登録済みの単価を、最初の基準として引き継ぐ
INSERT INTO "cost_policies" ("id", "effective_from", "labor_method", "overtime_premium", "overhead_method", "overhead_rate", "notes", "updated_at")
VALUES (gen_random_uuid(), '2000-01-01', 'PROCESS', 0, 'PROCESS_HOUR', 0, '最初の基準', CURRENT_TIMESTAMP);
INSERT INTO "process_rates" ("id", "process_id", "effective_from", "labor_rate", "overhead_rate", "notes", "updated_at")
SELECT gen_random_uuid(), "id", '2000-01-01', "labor_rate", "overhead_rate", '最初の単価', CURRENT_TIMESTAMP
FROM "processes";
ALTER TABLE "processes" DROP CONSTRAINT "processes_values", DROP COLUMN "labor_rate", DROP COLUMN "overhead_rate";

-- 工程の標準時間。計画に使った工程順序の版から写し、版を記録する前の計画では、予定時間をすべて加工の時間とみなす
ALTER TABLE "production_order_operations" ADD COLUMN "setup_minutes" DECIMAL(8,1) NOT NULL DEFAULT 0,
ADD COLUMN "run_minutes" DECIMAL(10,3) NOT NULL DEFAULT 0;
UPDATE "production_order_operations" o SET "setup_minutes" = s."setup_minutes", "run_minutes" = s."run_minutes"
FROM "production_orders" p JOIN "routing_steps" s ON s."routing_id" = p."routing_id"
WHERE p."id" = o."production_order_id" AND s."sequence" = o."sequence" AND s."process_id" = o."process_id";
UPDATE "production_order_operations" o SET "run_minutes" = ROUND(o."planned_minutes" / p."quantity", 3)
FROM "production_orders" p
WHERE p."id" = o."production_order_id" AND NOT EXISTS (
  SELECT 1 FROM "routing_steps" s
  WHERE s."routing_id" = p."routing_id" AND s."sequence" = o."sequence" AND s."process_id" = o."process_id"
);

-- 勤務パターンと、日ごとの勤務予定
CREATE TABLE "work_patterns" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "break_minutes" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "work_patterns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "employee_shifts" (
    "employee_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "work_pattern_id" UUID,
    "notes" VARCHAR(100) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_shifts_pkey" PRIMARY KEY ("employee_id","work_date")
);

ALTER TABLE "employees" ADD COLUMN "work_pattern_id" UUID;
ALTER TABLE "company_settings" ADD COLUMN "overtime_after_minutes" INTEGER NOT NULL DEFAULT 480,
ADD COLUMN "break_after_minutes" INTEGER NOT NULL DEFAULT 360;

-- 作業実績の部署・標準時間・時間外。登録済みの実績は、いまの所属と所定の勤務時間から求める
ALTER TABLE "work_logs" ADD COLUMN "department_id" UUID,
ADD COLUMN "standard_minutes" DECIMAL(12,1) NOT NULL DEFAULT 0,
ADD COLUMN "overtime_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "overtime_premium" DECIMAL(5,2) NOT NULL DEFAULT 0;
UPDATE "work_logs" w SET "department_id" = e."department_id" FROM "employees" e WHERE e."id" = w."employee_id";
ALTER TABLE "work_logs" ALTER COLUMN "department_id" SET NOT NULL;
UPDATE "work_logs" w SET "standard_minutes" = s."minutes"
FROM (
  SELECT l."id", ROUND(CASE l."work_type"
    WHEN 'RUN' THEN o."run_minutes" * (l."good_quantity" + l."defect_quantity")
    WHEN 'SETUP' THEN o."setup_minutes" * l."minutes" / SUM(l."minutes") OVER (PARTITION BY l."operation_id", l."work_type")
    ELSE 0 END, 1) AS "minutes"
  FROM "work_logs" l JOIN "production_order_operations" o ON o."id" = l."operation_id"
  WHERE l."cancelled_at" IS NULL AND l."minutes" IS NOT NULL
) s WHERE s."id" = w."id";
UPDATE "work_logs" w SET "overtime_minutes" = LEAST(w."minutes", CASE
  WHEN NOT d."is_working" THEN w."minutes"
  WHEN d."employment_type" = 'PART_TIME' THEN 0
  ELSE d."elapsed" - GREATEST(0, EXTRACT(EPOCH FROM LEAST(d."ended", d."closing") - GREATEST(d."started", d."opening")) / 60)::int
END)
FROM (
  SELECT l."id", e."employment_type",
    l."started_at" AT TIME ZONE 'Asia/Tokyo' AS "started", l."ended_at" AT TIME ZONE 'Asia/Tokyo' AS "ended",
    ROUND(EXTRACT(EPOCH FROM l."ended_at" - l."started_at") / 60)::int AS "elapsed",
    l."work_date" + c."work_start_time"::time AS "opening", l."work_date" + c."work_end_time"::time AS "closing",
    COALESCE(k."is_working", EXTRACT(ISODOW FROM l."work_date") < 6) AS "is_working"
  FROM "work_logs" l JOIN "employees" e ON e."id" = l."employee_id" CROSS JOIN "company_settings" c
  LEFT JOIN "calendar_days" k ON k."date" = l."work_date"
  WHERE l."started_at" IS NOT NULL AND l."ended_at" IS NOT NULL
) d WHERE d."id" = w."id" AND w."minutes" IS NOT NULL;

-- 休憩の打刻、勤怠の修正、有給休暇の付与
CREATE TYPE "AttendanceCorrectionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
CREATE TABLE "attendance_breaks" (
    "id" UUID NOT NULL,
    "attendance_record_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_breaks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "attendance_corrections" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "status" "AttendanceCorrectionStatus" NOT NULL DEFAULT 'PENDING',
    "type" "AttendanceType",
    "clock_in_at" TIMESTAMPTZ(3),
    "clock_out_at" TIMESTAMPTZ(3),
    "break_minutes" INTEGER NOT NULL DEFAULT 0,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "before_type" "AttendanceType",
    "before_clock_in_at" TIMESTAMPTZ(3),
    "before_clock_out_at" TIMESTAMPTZ(3),
    "before_break_minutes" INTEGER NOT NULL DEFAULT 0,
    "reason" VARCHAR(500) NOT NULL,
    "requested_by_id" UUID,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "rejection_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_corrections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "leave_grants" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "granted_on" DATE NOT NULL,
    "expires_on" DATE NOT NULL,
    "days" DECIMAL(4,1) NOT NULL,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leave_grants_pkey" PRIMARY KEY ("id")
);

-- 早退の回数と、遅刻・早退の時間。承認済の月は、登録済みの記録から求める
ALTER TABLE "attendance_months" ADD COLUMN "late_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "early_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "early_minutes" INTEGER NOT NULL DEFAULT 0;
UPDATE "attendance_months" m SET "late_minutes" = s."late", "early_count" = s."count", "early_minutes" = s."early"
FROM (
  SELECT r."employee_id", DATE_TRUNC('month', r."work_date")::date AS "month",
    COALESCE(SUM(r."late") FILTER (WHERE r."late" > 0), 0)::int AS "late",
    COUNT(*) FILTER (WHERE r."early" > 0)::int AS "count",
    COALESCE(SUM(r."early") FILTER (WHERE r."early" > 0), 0)::int AS "early"
  FROM (
    SELECT a."employee_id", a."work_date",
      FLOOR(EXTRACT(EPOCH FROM (a."clock_in_at" AT TIME ZONE 'Asia/Tokyo') - (a."work_date" + c."work_start_time"::time)) / 60) AS "late",
      FLOOR(EXTRACT(EPOCH FROM (a."work_date" + c."work_end_time"::time) - (a."clock_out_at" AT TIME ZONE 'Asia/Tokyo')) / 60) AS "early"
    FROM "attendance_records" a JOIN "employees" e ON e."id" = a."employee_id" CROSS JOIN "company_settings" c
    LEFT JOIN "calendar_days" k ON k."date" = a."work_date"
    WHERE a."type" = 'WORK' AND e."employment_type" <> 'PART_TIME'
      AND COALESCE(k."is_working", EXTRACT(ISODOW FROM a."work_date") < 6)
  ) r GROUP BY 1, 2
) s WHERE s."employee_id" = m."employee_id" AND s."month" = m."month" AND m."status" = 'APPROVED';

-- 検査基準と、検査の判定
CREATE TYPE "InspectionResult" AS ENUM ('PASSED', 'SPECIAL', 'FAILED');
CREATE TYPE "SamplingMethod" AS ENUM ('ALL', 'SAMPLE');
CREATE TABLE "inspection_standards" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "type" "InspectionType" NOT NULL,
    "process_id" UUID,
    "revision" INTEGER NOT NULL,
    "sampling" "SamplingMethod" NOT NULL DEFAULT 'ALL',
    "sample_size" DECIMAL(14,3),
    "allowed_defect_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "retired_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inspection_standards_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inspection_standard_items" (
    "id" UUID NOT NULL,
    "standard_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "method" VARCHAR(50) NOT NULL DEFAULT '',
    "lower_limit" DECIMAL(12,4),
    "upper_limit" DECIMAL(12,4),
    "unit" VARCHAR(10) NOT NULL DEFAULT '',
    "criteria" VARCHAR(100) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inspection_standard_items_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "inspections" ADD COLUMN "standard_id" UUID,
ADD COLUMN "allowed_defect_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN "result" "InspectionResult";
UPDATE "inspections" i SET "result" = CASE
  WHEN i."defect_quantity" > 0 OR i."quantity" = 0 THEN 'FAILED'
  WHEN EXISTS (SELECT 1 FROM "inspection_measurements" m WHERE m."inspection_id" = i."id" AND NOT m."is_passed") THEN 'SPECIAL'
  ELSE 'PASSED' END::"InspectionResult";
ALTER TABLE "inspections" ALTER COLUMN "result" SET NOT NULL;
ALTER TABLE "inspection_measurements" ADD COLUMN "standard_item_id" UUID,
ADD COLUMN "method" VARCHAR(50) NOT NULL DEFAULT '',
ADD COLUMN "criteria" VARCHAR(100) NOT NULL DEFAULT '';

-- 不適合の報告と対策
CREATE TYPE "DefectSource" AS ENUM ('INSPECTION', 'PRODUCTION', 'CUSTOMER', 'OTHER');
CREATE TYPE "DefectReportStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELLED');
CREATE TYPE "DefectDisposition" AS ENUM ('REWORK', 'SCRAP', 'ACCEPT', 'RETURN', 'OTHER');
CREATE TYPE "CorrectiveActionType" AS ENUM ('IMMEDIATE', 'CORRECTIVE', 'PREVENTIVE');
CREATE TYPE "CorrectiveActionStatus" AS ENUM ('OPEN', 'DONE', 'VERIFIED');
CREATE TABLE "defect_reports" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "status" "DefectReportStatus" NOT NULL DEFAULT 'OPEN',
    "source" "DefectSource" NOT NULL,
    "occurred_on" DATE NOT NULL,
    "item_id" UUID NOT NULL,
    "inspection_id" UUID,
    "work_log_id" UUID,
    "production_order_id" UUID,
    "supplier_id" UUID,
    "customer_id" UUID,
    "defect_category_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "disposition" "DefectDisposition",
    "disposition_notes" VARCHAR(500) NOT NULL DEFAULT '',
    "cause" VARCHAR(1000) NOT NULL DEFAULT '',
    "reporter_id" UUID NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,
    "close_notes" VARCHAR(500) NOT NULL DEFAULT '',
    "cancel_reason" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "defect_reports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "corrective_actions" (
    "id" UUID NOT NULL,
    "defect_report_id" UUID NOT NULL,
    "type" "CorrectiveActionType" NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "assignee_id" UUID NOT NULL,
    "due_date" DATE NOT NULL,
    "status" "CorrectiveActionStatus" NOT NULL DEFAULT 'OPEN',
    "completed_on" DATE,
    "result" VARCHAR(500) NOT NULL DEFAULT '',
    "completed_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "verified_by_id" UUID,
    "verification" VARCHAR(500) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "corrective_actions_pkey" PRIMARY KEY ("id")
);

-- 索引と参照
CREATE UNIQUE INDEX "cost_policies_effective_from_key" ON "cost_policies"("effective_from");
CREATE UNIQUE INDEX "process_rates_process_id_effective_from_key" ON "process_rates"("process_id", "effective_from");
CREATE UNIQUE INDEX "employee_rates_employee_id_effective_from_key" ON "employee_rates"("employee_id", "effective_from");
CREATE UNIQUE INDEX "defect_categories_code_key" ON "defect_categories"("code");
CREATE UNIQUE INDEX "defect_categories_name_key" ON "defect_categories"("name");
CREATE INDEX "inspection_standards_item_id_type_idx" ON "inspection_standards"("item_id", "type");
CREATE INDEX "inspection_standards_process_id_idx" ON "inspection_standards"("process_id");
CREATE UNIQUE INDEX "inspection_standard_items_standard_id_line_number_key" ON "inspection_standard_items"("standard_id", "line_number");
CREATE UNIQUE INDEX "defect_reports_number_key" ON "defect_reports"("number");
CREATE INDEX "defect_reports_status_occurred_on_idx" ON "defect_reports"("status", "occurred_on" DESC);
CREATE INDEX "defect_reports_occurred_on_idx" ON "defect_reports"("occurred_on");
CREATE INDEX "defect_reports_item_id_idx" ON "defect_reports"("item_id");
CREATE INDEX "defect_reports_inspection_id_idx" ON "defect_reports"("inspection_id");
CREATE INDEX "defect_reports_work_log_id_idx" ON "defect_reports"("work_log_id");
CREATE INDEX "defect_reports_production_order_id_idx" ON "defect_reports"("production_order_id");
CREATE INDEX "defect_reports_supplier_id_idx" ON "defect_reports"("supplier_id");
CREATE INDEX "defect_reports_customer_id_idx" ON "defect_reports"("customer_id");
CREATE INDEX "defect_reports_defect_category_id_idx" ON "defect_reports"("defect_category_id");
CREATE INDEX "defect_reports_reporter_id_idx" ON "defect_reports"("reporter_id");
CREATE INDEX "corrective_actions_defect_report_id_idx" ON "corrective_actions"("defect_report_id");
CREATE INDEX "corrective_actions_status_due_date_idx" ON "corrective_actions"("status", "due_date");
CREATE INDEX "corrective_actions_assignee_id_idx" ON "corrective_actions"("assignee_id");
CREATE UNIQUE INDEX "work_patterns_code_key" ON "work_patterns"("code");
CREATE UNIQUE INDEX "work_patterns_name_key" ON "work_patterns"("name");
CREATE INDEX "employee_shifts_work_date_idx" ON "employee_shifts"("work_date");
CREATE INDEX "employee_shifts_work_pattern_id_idx" ON "employee_shifts"("work_pattern_id");
CREATE INDEX "attendance_breaks_attendance_record_id_started_at_idx" ON "attendance_breaks"("attendance_record_id", "started_at");
CREATE INDEX "attendance_corrections_employee_id_work_date_idx" ON "attendance_corrections"("employee_id", "work_date");
CREATE INDEX "attendance_corrections_status_work_date_idx" ON "attendance_corrections"("status", "work_date");
CREATE INDEX "leave_grants_expires_on_idx" ON "leave_grants"("expires_on");
CREATE UNIQUE INDEX "leave_grants_employee_id_granted_on_key" ON "leave_grants"("employee_id", "granted_on");
CREATE INDEX "employees_work_pattern_id_idx" ON "employees"("work_pattern_id");
CREATE INDEX "inspection_defects_defect_category_id_idx" ON "inspection_defects"("defect_category_id");
CREATE INDEX "inspection_measurements_standard_item_id_idx" ON "inspection_measurements"("standard_item_id");
CREATE INDEX "inspections_standard_id_idx" ON "inspections"("standard_id");
CREATE INDEX "work_logs_department_id_work_date_idx" ON "work_logs"("department_id", "work_date");
CREATE INDEX "work_logs_defect_category_id_idx" ON "work_logs"("defect_category_id");
ALTER TABLE "employees" ADD CONSTRAINT "employees_work_pattern_id_fkey" FOREIGN KEY ("work_pattern_id") REFERENCES "work_patterns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cost_policies" ADD CONSTRAINT "cost_policies_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_rates" ADD CONSTRAINT "process_rates_process_id_fkey" FOREIGN KEY ("process_id") REFERENCES "processes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "process_rates" ADD CONSTRAINT "process_rates_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_rates" ADD CONSTRAINT "employee_rates_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employee_rates" ADD CONSTRAINT "employee_rates_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_defect_category_id_fkey" FOREIGN KEY ("defect_category_id") REFERENCES "defect_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_standard_id_fkey" FOREIGN KEY ("standard_id") REFERENCES "inspection_standards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspection_measurements" ADD CONSTRAINT "inspection_measurements_standard_item_id_fkey" FOREIGN KEY ("standard_item_id") REFERENCES "inspection_standard_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspection_defects" ADD CONSTRAINT "inspection_defects_defect_category_id_fkey" FOREIGN KEY ("defect_category_id") REFERENCES "defect_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspection_standards" ADD CONSTRAINT "inspection_standards_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspection_standards" ADD CONSTRAINT "inspection_standards_process_id_fkey" FOREIGN KEY ("process_id") REFERENCES "processes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspection_standards" ADD CONSTRAINT "inspection_standards_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inspection_standard_items" ADD CONSTRAINT "inspection_standard_items_standard_id_fkey" FOREIGN KEY ("standard_id") REFERENCES "inspection_standards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_work_log_id_fkey" FOREIGN KEY ("work_log_id") REFERENCES "work_logs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_defect_category_id_fkey" FOREIGN KEY ("defect_category_id") REFERENCES "defect_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_defect_report_id_fkey" FOREIGN KEY ("defect_report_id") REFERENCES "defect_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_completed_by_id_fkey" FOREIGN KEY ("completed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_shifts" ADD CONSTRAINT "employee_shifts_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_shifts" ADD CONSTRAINT "employee_shifts_work_pattern_id_fkey" FOREIGN KEY ("work_pattern_id") REFERENCES "work_patterns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_breaks" ADD CONSTRAINT "attendance_breaks_attendance_record_id_fkey" FOREIGN KEY ("attendance_record_id") REFERENCES "attendance_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "leave_grants" ADD CONSTRAINT "leave_grants_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "leave_grants" ADD CONSTRAINT "leave_grants_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "processes" ADD CONSTRAINT "processes_values" CHECK ("daily_capacity_minutes" > 0);
ALTER TABLE "process_rates" ADD CONSTRAINT "process_rates_values" CHECK ("labor_rate" >= 0 AND "overhead_rate" >= 0);
ALTER TABLE "employee_rates" ADD CONSTRAINT "employee_rates_values" CHECK ("hourly_rate" > 0);
ALTER TABLE "cost_policies" ADD CONSTRAINT "cost_policies_values" CHECK (
  "overtime_premium" BETWEEN 0 AND 100 AND "overhead_rate" >= 0 AND ("overhead_method" <> 'PROCESS_HOUR' OR "overhead_rate" = 0)
);
ALTER TABLE "production_order_operations" ADD CONSTRAINT "production_order_operations_standard_times" CHECK (
  "setup_minutes" >= 0 AND "run_minutes" >= 0
);
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_values" CHECK (
  "good_quantity" >= 0 AND "defect_quantity" >= 0 AND "labor_rate" >= 0 AND "overhead_rate" >= 0
  AND "labor_cost" >= 0 AND "overhead_cost" >= 0 AND "standard_minutes" >= 0 AND "overtime_premium" BETWEEN 0 AND 100
  AND ("minutes" > 0 OR ("minutes" IS NULL AND "started_at" IS NOT NULL AND "ended_at" IS NULL))
  AND "overtime_minutes" BETWEEN 0 AND COALESCE("minutes", 0)
  AND ("defect_quantity" = 0 OR "defect_category_id" IS NOT NULL)
);
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_attendance_rules" CHECK (
  "overtime_after_minutes" BETWEEN 60 AND 1440 AND "break_after_minutes" BETWEEN 0 AND 1440
);
ALTER TABLE "work_patterns" ADD CONSTRAINT "work_patterns_values" CHECK (
  "start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  AND "start_time" <> "end_time" AND "break_minutes" BETWEEN 0 AND 480
);
ALTER TABLE "attendance_breaks" ADD CONSTRAINT "attendance_breaks_times" CHECK ("ended_at" IS NULL OR "ended_at" >= "started_at");
-- 同時に取れる休憩は 1 つだけ
CREATE UNIQUE INDEX "attendance_breaks_one_open" ON "attendance_breaks"("attendance_record_id") WHERE "ended_at" IS NULL;
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_values" CHECK (
  "break_minutes" BETWEEN 0 AND 480 AND "reason" <> '' AND (("status" IN ('APPROVED', 'REJECTED')) = ("decided_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "attendance_corrections_one_pending" ON "attendance_corrections"("employee_id", "work_date")
  WHERE "status" = 'PENDING';
ALTER TABLE "leave_grants" ADD CONSTRAINT "leave_grants_values" CHECK ("days" > 0 AND "expires_on" > "granted_on");
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_allowed_defect_rate" CHECK ("allowed_defect_rate" BETWEEN 0 AND 100);
ALTER TABLE "inspection_standards" ADD CONSTRAINT "inspection_standards_values" CHECK (
  "revision" > 0 AND "allowed_defect_rate" BETWEEN 0 AND 100
  AND ("type" = 'IN_PROCESS') = ("process_id" IS NOT NULL)
  AND CASE "sampling" WHEN 'SAMPLE' THEN "sample_size" > 0 AND "type" <> 'FINAL' ELSE "sample_size" IS NULL END
);
ALTER TABLE "inspection_standard_items" ADD CONSTRAINT "inspection_standard_items_limits" CHECK (
  "lower_limit" IS NULL OR "upper_limit" IS NULL OR "lower_limit" <= "upper_limit"
);
-- 版の番号は対象ごとに重複せず、使用中の版は対象ごとに 1 つだけ
CREATE UNIQUE INDEX "inspection_standards_revision_key" ON "inspection_standards"("item_id", "type", COALESCE("process_id", "item_id"), "revision");
CREATE UNIQUE INDEX "inspection_standards_current_key" ON "inspection_standards"("item_id", "type", COALESCE("process_id", "item_id"))
  WHERE "retired_at" IS NULL;
ALTER TABLE "defect_reports" ADD CONSTRAINT "defect_reports_values" CHECK (
  "quantity" > 0 AND (("status" = 'CLOSED') = ("closed_at" IS NOT NULL)) AND ("status" <> 'CLOSED' OR ("cause" <> '' AND "disposition" IS NOT NULL))
);
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_status" CHECK (
  ("status" = 'OPEN') = ("completed_on" IS NULL) AND ("status" = 'VERIFIED') = ("verified_at" IS NOT NULL)
);

-- 登録した単価と基準は変更できない。まだ適用していないものだけを、画面から取り消せる
CREATE TRIGGER "cost_policies_values_fixed" BEFORE UPDATE ON "cost_policies"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "process_rates_values_fixed" BEFORE UPDATE ON "process_rates"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "employee_rates_values_fixed" BEFORE UPDATE ON "employee_rates"
  FOR EACH ROW EXECUTE FUNCTION "reject_posted_change"();

-- 原価の基準と単価を登録する権限。既にあるロールにも、初期の内容と同じ権限を付ける
INSERT INTO "permissions" ("id", "code", "module", "action", "name", "sort_order", "updated_at")
VALUES (gen_random_uuid(), 'costs.edit', 'costs', 'edit', '製造原価(登録・更新)', 311, CURRENT_TIMESTAMP);
INSERT INTO "role_permissions" ("role_id", "permission")
SELECT "id", 'costs.edit' FROM "roles" WHERE "code" IN ('PRODUCTION_MANAGER', 'ACCOUNTING');
