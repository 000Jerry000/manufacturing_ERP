-- 期限と在庫の警告。在庫が安全在庫を下回ったとき、支払期限や納期、必要日を過ぎたときに知らせる
ALTER TYPE "NotificationCategory" ADD VALUE 'ALERT';

-- 追加した値は、同じトランザクションの中では使えないため、文字列で入れる
INSERT INTO "notification_policies" ("category", "is_required", "updated_at")
VALUES ('ALERT'::text::"NotificationCategory", false, CURRENT_TIMESTAMP)
ON CONFLICT ("category") DO NOTHING;

-- 毎日の確認で、同じ警告を同じ人に 2 回送らないための目印
ALTER TABLE "notifications" ADD COLUMN "dedupe_key" VARCHAR(120);
CREATE UNIQUE INDEX "notifications_user_id_dedupe_key_key" ON "notifications" ("user_id", "dedupe_key")
  WHERE "dedupe_key" IS NOT NULL;
