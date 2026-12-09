-- 部品構成と工程順序に版を持たせる。変更前の内容を残し、製造指示がどの版で計画されたかを記録する
CREATE TABLE "boms" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "boms_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "routings" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routings_pkey" PRIMARY KEY ("id")
);

-- いまの内容を第 1 版にする。構成や工程を変えると品目の更新日時も変わるため、その日時を引き継ぐ
INSERT INTO "boms" ("id", "product_id", "revision", "created_at", "updated_at")
SELECT gen_random_uuid(), i."id", 1, i."updated_at", i."updated_at"
FROM "items" i WHERE EXISTS (SELECT 1 FROM "bom_lines" l WHERE l."product_id" = i."id");
INSERT INTO "routings" ("id", "product_id", "revision", "created_at", "updated_at")
SELECT gen_random_uuid(), i."id", 1, i."updated_at", i."updated_at"
FROM "items" i WHERE EXISTS (SELECT 1 FROM "routing_steps" s WHERE s."product_id" = i."id");

CREATE UNIQUE INDEX "boms_product_id_revision_key" ON "boms"("product_id", "revision");
CREATE UNIQUE INDEX "boms_id_product_id_key" ON "boms"("id", "product_id");
CREATE UNIQUE INDEX "routings_product_id_revision_key" ON "routings"("product_id", "revision");
ALTER TABLE "boms" ADD CONSTRAINT "boms_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("item_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "boms" ADD CONSTRAINT "boms_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "routings" ADD CONSTRAINT "routings_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("item_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "routings" ADD CONSTRAINT "routings_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- bom_lines.product_id は、自分自身を部材にすることを防ぐ CHECK 制約のために残す
ALTER TABLE "bom_lines"
  DROP CONSTRAINT "bom_lines_product_id_fkey",
  ADD COLUMN "bom_id" UUID,
  ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "bom_lines" l SET "bom_id" = b."id", "created_at" = b."created_at" FROM "boms" b WHERE b."product_id" = l."product_id";
ALTER TABLE "bom_lines" ALTER COLUMN "bom_id" SET NOT NULL;
DROP INDEX "bom_lines_product_id_component_item_id_key";
CREATE UNIQUE INDEX "bom_lines_bom_id_component_item_id_key" ON "bom_lines"("bom_id", "component_item_id");
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_bom_id_product_id_fkey" FOREIGN KEY ("bom_id", "product_id") REFERENCES "boms"("id", "product_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "routing_steps"
  ADD COLUMN "routing_id" UUID,
  ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "routing_steps" s SET "routing_id" = r."id", "created_at" = r."created_at" FROM "routings" r WHERE r."product_id" = s."product_id";
ALTER TABLE "routing_steps" ALTER COLUMN "routing_id" SET NOT NULL, DROP COLUMN "product_id";
CREATE UNIQUE INDEX "routing_steps_routing_id_sequence_key" ON "routing_steps"("routing_id", "sequence");
ALTER TABLE "routing_steps" ADD CONSTRAINT "routing_steps_routing_id_fkey" FOREIGN KEY ("routing_id") REFERENCES "routings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- これまでの製造指示は、どの内容で計画したかが分からないため NULL のままにする
ALTER TABLE "production_orders" ADD COLUMN "bom_id" UUID, ADD COLUMN "routing_id" UUID;
CREATE INDEX "production_orders_bom_id_idx" ON "production_orders"("bom_id");
CREATE INDEX "production_orders_routing_id_idx" ON "production_orders"("routing_id");
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "boms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_routing_id_fkey" FOREIGN KEY ("routing_id") REFERENCES "routings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma のスキーマでは表現できない制約
ALTER TABLE "boms" ADD CONSTRAINT "boms_values" CHECK ("revision" > 0);
ALTER TABLE "routings" ADD CONSTRAINT "routings_values" CHECK ("revision" > 0);
-- 使用中の版は、製品ごとに 1 つ
CREATE UNIQUE INDEX "boms_current_key" ON "boms"("product_id") WHERE "is_current";
CREATE UNIQUE INDEX "routings_current_key" ON "routings"("product_id") WHERE "is_current";
