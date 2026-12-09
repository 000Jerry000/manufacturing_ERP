-- 月次締め。締めた月の日付では、在庫の入出庫、売上、請求、入金を登録・取消できない
CREATE TABLE "monthly_closings" (
    "id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "monthly_closings_pkey" PRIMARY KEY ("id"),
    -- 月は 1 日で表す
    CONSTRAINT "monthly_closings_first_day" CHECK (EXTRACT(DAY FROM "month") = 1)
);

CREATE UNIQUE INDEX "monthly_closings_month_key" ON "monthly_closings"("month");

ALTER TABLE "monthly_closings" ADD CONSTRAINT "monthly_closings_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 月次締めの権限。経理には締めと解除を、経営層には参照を付ける
INSERT INTO "permissions" ("id", "code", "module", "action", "name", "sort_order", "updated_at")
SELECT gen_random_uuid(), v.*, CURRENT_TIMESTAMP FROM (VALUES
  ('closing.view', 'closing', 'view', '月次締め(参照)', 462),
  ('closing.edit', 'closing', 'edit', '月次締め(登録・更新)', 464)
) AS v;
INSERT INTO "role_permissions" ("role_id", "permission")
SELECT r."id", p."code" FROM "roles" r CROSS JOIN (VALUES ('closing.view'), ('closing.edit')) AS p("code")
WHERE r."code" = 'ACCOUNTING';
INSERT INTO "role_permissions" ("role_id", "permission")
SELECT "id", 'closing.view' FROM "roles" WHERE "code" = 'MANAGEMENT';
