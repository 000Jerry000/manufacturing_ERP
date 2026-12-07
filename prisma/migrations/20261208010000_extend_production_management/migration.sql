-- 部品構成の適用開始日。登録した日から使っていたものとし、それより前に始めた製造があれば、その開始予定日までさかのぼる
ALTER TABLE "boms" ADD COLUMN "effective_from" DATE, ADD COLUMN "notes" VARCHAR(200) NOT NULL DEFAULT '';
UPDATE "boms" b SET "effective_from" = LEAST(
  (b."created_at" AT TIME ZONE 'Asia/Tokyo')::date,
  (SELECT MIN(o."planned_start") FROM "production_orders" o WHERE o."bom_id" = b."id")
);
ALTER TABLE "boms" ALTER COLUMN "effective_from" SET NOT NULL;
-- 使用中の版は、適用開始日から決める
DROP INDEX "boms_current_key";
ALTER TABLE "boms" DROP COLUMN "is_current";
CREATE INDEX "boms_product_id_effective_from_idx" ON "boms"("product_id", "effective_from");

ALTER TABLE "routings" ADD COLUMN "notes" VARCHAR(200) NOT NULL DEFAULT '';

-- 製造指示の担当部署と責任者、工程の担当者
ALTER TABLE "production_orders" ADD COLUMN "department_id" UUID, ADD COLUMN "manager_id" UUID;
CREATE INDEX "production_orders_department_id_idx" ON "production_orders"("department_id");
CREATE INDEX "production_orders_manager_id_idx" ON "production_orders"("manager_id");
CREATE INDEX "production_orders_completed_at_idx" ON "production_orders"("completed_at");
ALTER TABLE "production_orders"
  ADD CONSTRAINT "production_orders_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "production_orders_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "production_order_operations" ADD COLUMN "assignee_id" UUID;
CREATE INDEX "production_order_operations_assignee_id_idx" ON "production_order_operations"("assignee_id");
ALTER TABLE "production_order_operations"
  ADD CONSTRAINT "production_order_operations_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 作業実績の休憩時間。開始と終了を記録した作業では、経過時間と作業時間の差から求める
ALTER TABLE "work_logs" ADD COLUMN "break_minutes" INTEGER NOT NULL DEFAULT 0;
UPDATE "work_logs" SET "break_minutes" = GREATEST(ROUND(EXTRACT(EPOCH FROM "ended_at" - "started_at") / 60)::int - "minutes", 0)
WHERE "ended_at" IS NOT NULL AND "minutes" IS NOT NULL;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_times" CHECK (
  "break_minutes" >= 0 AND ("ended_at" IS NULL OR ("started_at" IS NOT NULL AND "ended_at" >= "started_at"))
);
