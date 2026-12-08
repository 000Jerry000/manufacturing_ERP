-- ロールの追加、通知の種類と設定、分析とお知らせの基準、導入前の売上

-- ---- ロール ------------------------------------------------
-- ロールを画面から追加できるように、コードを列挙型から文字列に変える。登録済みのコードは、そのまま引き継ぐ
ALTER TABLE "roles" ALTER COLUMN "code" TYPE VARCHAR(30) USING "code"::text;
DROP TYPE "RoleCode";
ALTER TABLE "roles" ADD COLUMN "is_system" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
UPDATE "roles" SET "is_system" = true;
ALTER TABLE "roles" ADD CONSTRAINT "roles_code_format" CHECK ("code" ~ '^[A-Z][A-Z0-9_]*$');

-- コードで権限を判定するロールがあるため、コードの変更と、はじめからあるロールの削除を拒否する
CREATE FUNCTION "protect_system_roles"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."is_system" THEN
      RAISE EXCEPTION 'system role % cannot be deleted', OLD."code";
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."code" <> OLD."code" OR NEW."is_system" <> OLD."is_system" THEN
    RAISE EXCEPTION 'role code cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "roles_protect_system" BEFORE UPDATE OR DELETE ON "roles"
  FOR EACH ROW EXECUTE FUNCTION "protect_system_roles"();

-- ---- 通知 --------------------------------------------------
CREATE TYPE "NotificationCategory" AS ENUM ('APPROVAL_REQUEST', 'APPROVAL_RESULT', 'ASSIGNMENT', 'SALES', 'PRODUCTION', 'PURCHASING', 'QUALITY', 'ACCOUNT');

-- 届いている通知は、見出しから種類を決める
ALTER TABLE "notifications" ADD COLUMN "category" "NotificationCategory";
UPDATE "notifications" SET "category" = (CASE
  WHEN "title" LIKE '%承認依頼%' OR "title" = '対策の効果を確認してください' THEN 'APPROVAL_REQUEST'
  WHEN "title" LIKE '%承認されました' OR "title" LIKE '%承認され、確定しました' OR "title" LIKE '%差し戻されました'
    OR "title" LIKE '%却下されました' OR "title" LIKE '%修正されました' OR "title" LIKE '%取り消されました' THEN 'APPROVAL_RESULT'
  WHEN "title" LIKE '%担当%' OR "title" = '対策のやり直しを依頼されました' THEN 'ASSIGNMENT'
  WHEN "title" = '不適合が報告されました' THEN 'QUALITY'
  WHEN "title" LIKE '%購買依頼%' OR "title" LIKE '%入荷%' OR "title" LIKE '仕入先%' THEN 'PURCHASING'
  WHEN "title" LIKE 'ロール%' OR "title" LIKE '利用できる機能%' THEN 'ACCOUNT'
  WHEN "title" LIKE '受注%' THEN 'SALES'
  WHEN "title" LIKE '%工程%' OR "title" LIKE '%製造%' THEN 'PRODUCTION'
  ELSE 'APPROVAL_RESULT'
END)::"NotificationCategory";
ALTER TABLE "notifications" ALTER COLUMN "category" SET NOT NULL;

CREATE TABLE "notification_policies" (
    "category" "NotificationCategory" NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_policies_pkey" PRIMARY KEY ("category")
);

CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "is_enabled" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id","category")
);
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 承認の依頼と権限の変更は、仕事が止まったり見落としたりしないように、はじめは止められない設定にする
INSERT INTO "notification_policies" ("category", "is_required", "updated_at")
SELECT "category", "category" IN ('APPROVAL_REQUEST', 'ACCOUNT'), CURRENT_TIMESTAMP
FROM unnest(enum_range(NULL::"NotificationCategory")) AS "category";
-- 会社全体で止めた通知を、止められない通知にすることはできない
ALTER TABLE "notification_policies" ADD CONSTRAINT "notification_policies_required" CHECK ("is_enabled" OR NOT "is_required");

-- ---- 分析とお知らせの基準 ----------------------------------
ALTER TABLE "company_settings" ADD COLUMN "overtime_limit_hours" INTEGER NOT NULL DEFAULT 45,
  ADD COLUMN "efficiency_alert_rate" INTEGER NOT NULL DEFAULT 80,
  ADD COLUMN "slow_moving_days" INTEGER NOT NULL DEFAULT 90,
  ADD COLUMN "reorder_usage_days" INTEGER NOT NULL DEFAULT 90,
  ADD COLUMN "quotation_valid_days" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_thresholds" CHECK (
  "overtime_limit_hours" BETWEEN 1 AND 100 AND "efficiency_alert_rate" BETWEEN 1 AND 100
  AND "slow_moving_days" BETWEEN 1 AND 730 AND "reorder_usage_days" BETWEEN 7 AND 365
  AND "quotation_valid_days" BETWEEN 1 AND 365
);
UPDATE "permissions" SET "name" = replace("name", '自社情報', '自社情報と設定'), "updated_at" = CURRENT_TIMESTAMP
WHERE "module" = 'settings';

-- ---- 導入前の売上 ------------------------------------------
CREATE TABLE "prior_sales" (
    "id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(14,0) NOT NULL,
    "cost" DECIMAL(14,0) NOT NULL,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "prior_sales_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "prior_sales_month_key" ON "prior_sales"("month");
ALTER TABLE "prior_sales" ADD CONSTRAINT "prior_sales_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prior_sales" ADD CONSTRAINT "prior_sales_values" CHECK (
  EXTRACT(DAY FROM "month") = 1 AND "amount" >= 0 AND "cost" >= 0
);
