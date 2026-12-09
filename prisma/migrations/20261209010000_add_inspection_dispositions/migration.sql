-- 受入検査で不合格にした品物の扱い。仕入先への返品(代替品か値引き)か、社内での廃棄を選ぶ
CREATE TYPE "RejectDisposition" AS ENUM ('RETURN_REPLACE', 'RETURN_REFUND', 'SCRAP');

ALTER TABLE "inspections" ADD COLUMN     "disposition" "RejectDisposition",
ADD COLUMN     "rejected_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "rejects_lot" BOOLEAN NOT NULL DEFAULT false;

-- これまでの受入検査は、不合格数だけを在庫から除き、廃棄として記録していた
UPDATE "inspections" SET "rejected_quantity" = "defect_quantity", "disposition" = 'SCRAP'
WHERE "type" = 'RECEIVING' AND "defect_quantity" > 0;

ALTER TABLE "inspections" ADD CONSTRAINT "inspections_rejection" CHECK (
  "rejected_quantity" >= 0
  AND ("type" = 'RECEIVING' OR ("rejected_quantity" = 0 AND "disposition" IS NULL AND NOT "rejects_lot"))
  AND (("rejected_quantity" = 0) = ("disposition" IS NULL))
);

-- 入荷の 1 明細に、受入検査は 1 つまで(取り消したものを除く)
CREATE UNIQUE INDEX "inspections_receiving_line_key" ON "inspections"("goods_receipt_line_id")
WHERE "goods_receipt_line_id" IS NOT NULL AND "status" <> 'CANCELLED';

-- 受入検査の不合格から作った返品
ALTER TABLE "purchase_returns" ADD COLUMN     "inspection_id" UUID;

CREATE UNIQUE INDEX "purchase_returns_inspection_id_key" ON "purchase_returns"("inspection_id");

ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
