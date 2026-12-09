-- 返品した数を受注残に戻し、代わりの品を出荷する返品。取り消すときに、受注残を元に戻すために残す
ALTER TABLE "sales" ADD COLUMN "reopens_order" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sales" ADD CONSTRAINT "sales_reopens_order" CHECK (
  NOT "reopens_order" OR ("type" = 'RETURN' AND "reverses_id" IS NULL)
);
