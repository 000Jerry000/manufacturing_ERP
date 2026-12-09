-- 締めの請求書に「前回御請求額・御入金額・繰越金額」を載せるため、作成した時点の前回請求額を残す
ALTER TABLE "invoices" ADD COLUMN "previous_billed" DECIMAL(14,0) NOT NULL DEFAULT 0;

-- 発行済の締め請求は、締日の前にある、取り消していない締め請求の「今回御請求額」(繰越 + 今回分)で埋める
ALTER TABLE "invoices" DISABLE TRIGGER "invoices_issued_values";
UPDATE "invoices" i SET "previous_billed" = COALESCE((
  SELECT p."carried_over" + p."total_amount" FROM "invoices" p
  WHERE p."customer_id" = i."customer_id" AND p."billing_type" = 'CLOSING' AND p."cancelled_at" IS NULL
    AND p."closing_date" < i."closing_date"
  ORDER BY p."closing_date" DESC LIMIT 1
), 0)
WHERE i."billing_type" = 'CLOSING';
ALTER TABLE "invoices" ENABLE TRIGGER "invoices_issued_values";

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_previous_billed" CHECK (
  "previous_billed" >= 0 AND ("billing_type" = 'CLOSING' OR "previous_billed" = 0)
);
