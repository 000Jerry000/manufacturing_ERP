-- 追加請求。型代・送料・設計費や、単価の訂正による増額など、出荷によらない売上
ALTER TYPE "SaleType" ADD VALUE 'CHARGE';

ALTER TABLE "sales" ALTER COLUMN "shipment_id" DROP NOT NULL;

-- 追加した値は同じトランザクションでは使えないため、文字列で比べる
-- 出荷を持たないのは、追加請求と、その取消だけ
ALTER TABLE "sales" ADD CONSTRAINT "sales_shipment_required" CHECK ("shipment_id" IS NOT NULL OR "type"::text = 'CHARGE');

-- 売上と追加請求は正、返品と値引は負。取消はその反対
ALTER TABLE "sales" DROP CONSTRAINT "sales_sign";
ALTER TABLE "sales" ADD CONSTRAINT "sales_sign" CHECK (
  CASE WHEN ("type"::text IN ('SALE', 'CHARGE')) = ("reverses_id" IS NULL) THEN "amount" >= 0 ELSE "amount" <= 0 END
);
-- 返品と値引には対象の売上があり、売上にはない。追加請求は、単価の訂正による増額のときだけ対象の売上を持つ
ALTER TABLE "sales" DROP CONSTRAINT "sales_original";
ALTER TABLE "sales" ADD CONSTRAINT "sales_original" CHECK (
  "type"::text = 'CHARGE' OR ("type"::text = 'SALE') = ("original_id" IS NULL)
);
