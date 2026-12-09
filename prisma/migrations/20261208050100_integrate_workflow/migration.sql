-- 製造指示の不足から作る購買依頼と、二重の送信を防ぐための記録

-- ---- 購買依頼 ----------------------------------------------
ALTER TABLE "purchase_requests" ADD COLUMN "production_order_id" UUID;
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_production_order_id_fkey"
  FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "purchase_requests_production_order_id_idx" ON "purchase_requests"("production_order_id");
-- 作成の方法と、製造指示の有無が食い違わないようにする
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_production_source"
  CHECK (("source" = 'PRODUCTION') = ("production_order_id" IS NOT NULL));

-- ---- 二重の送信 --------------------------------------------
CREATE TABLE "operation_requests" (
    "key" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "content_hash" CHAR(64) NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "result" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operation_requests_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "operation_requests_created_at_idx" ON "operation_requests"("created_at");
CREATE INDEX "operation_requests_user_id_idx" ON "operation_requests"("user_id");
ALTER TABLE "operation_requests" ADD CONSTRAINT "operation_requests_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
