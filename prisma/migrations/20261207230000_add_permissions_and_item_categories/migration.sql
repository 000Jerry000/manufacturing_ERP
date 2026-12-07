-- 権限の一覧を表にし、ロールに付与できる権限を外部キーで保証する
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "module" VARCHAR(40) NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- src/lib/permissions.ts の定義と同じ内容。権限を増やすときは、新しいマイグレーションで行を追加する
INSERT INTO "permissions" ("id", "code", "module", "action", "name", "sort_order", "updated_at")
SELECT gen_random_uuid(), v.*, CURRENT_TIMESTAMP FROM (VALUES
  ('customers.view', 'customers', 'view', '得意先(参照)', 10),
  ('customers.edit', 'customers', 'edit', '得意先(登録・更新)', 20),
  ('suppliers.view', 'suppliers', 'view', '仕入先(参照)', 30),
  ('suppliers.edit', 'suppliers', 'edit', '仕入先(登録・更新)', 40),
  ('products.view', 'products', 'view', '製品(参照)', 50),
  ('products.edit', 'products', 'edit', '製品(登録・更新)', 60),
  ('materials.view', 'materials', 'view', '材料(参照)', 70),
  ('materials.edit', 'materials', 'edit', '材料(登録・更新)', 80),
  ('quotations.view', 'quotations', 'view', '見積(参照)', 90),
  ('quotations.edit', 'quotations', 'edit', '見積(登録・更新)', 100),
  ('quotations.approve', 'quotations', 'approve', '見積(承認)', 110),
  ('salesOrders.view', 'salesOrders', 'view', '受注(参照)', 120),
  ('salesOrders.edit', 'salesOrders', 'edit', '受注(登録・更新)', 130),
  ('salesOrders.approve', 'salesOrders', 'approve', '受注(承認)', 140),
  ('shipments.view', 'shipments', 'view', '出荷(参照)', 150),
  ('shipments.edit', 'shipments', 'edit', '出荷(登録・更新)', 160),
  ('sales.view', 'sales', 'view', '売上(参照)', 170),
  ('sales.edit', 'sales', 'edit', '売上(登録・更新)', 180),
  ('productionPlans.view', 'productionPlans', 'view', '生産計画(参照)', 190),
  ('productionPlans.edit', 'productionPlans', 'edit', '生産計画(登録・更新)', 200),
  ('productionOrders.view', 'productionOrders', 'view', '製造指示(参照)', 210),
  ('productionOrders.edit', 'productionOrders', 'edit', '製造指示(登録・更新)', 220),
  ('productionOrders.approve', 'productionOrders', 'approve', '製造指示(承認)', 230),
  ('processes.view', 'processes', 'view', '工程管理(参照)', 240),
  ('processes.edit', 'processes', 'edit', '工程管理(登録・更新)', 250),
  ('workLogs.view', 'workLogs', 'view', '作業実績(参照)', 260),
  ('workLogs.edit', 'workLogs', 'edit', '作業実績(登録・更新)', 270),
  ('inspections.view', 'inspections', 'view', '品質検査(参照)', 280),
  ('inspections.edit', 'inspections', 'edit', '品質検査(登録・更新)', 290),
  ('inspections.approve', 'inspections', 'approve', '品質検査(承認)', 300),
  ('costs.view', 'costs', 'view', '製造原価(参照)', 310),
  ('purchaseOrders.view', 'purchaseOrders', 'view', '発注(参照)', 320),
  ('purchaseOrders.edit', 'purchaseOrders', 'edit', '発注(登録・更新)', 330),
  ('purchaseOrders.approve', 'purchaseOrders', 'approve', '発注(承認)', 340),
  ('goodsReceipts.view', 'goodsReceipts', 'view', '入荷(参照)', 350),
  ('goodsReceipts.edit', 'goodsReceipts', 'edit', '入荷(登録・更新)', 360),
  ('inventory.view', 'inventory', 'view', '在庫(参照)', 370),
  ('inventory.edit', 'inventory', 'edit', '在庫(登録・更新)', 380),
  ('stocktakes.view', 'stocktakes', 'view', '棚卸(参照)', 390),
  ('stocktakes.edit', 'stocktakes', 'edit', '棚卸(登録・更新)', 400),
  ('stocktakes.approve', 'stocktakes', 'approve', '棚卸(承認)', 410),
  ('invoices.view', 'invoices', 'view', '請求(参照)', 420),
  ('invoices.edit', 'invoices', 'edit', '請求(登録・更新)', 430),
  ('invoices.approve', 'invoices', 'approve', '請求(承認)', 440),
  ('payments.view', 'payments', 'view', '入金(参照)', 450),
  ('payments.edit', 'payments', 'edit', '入金(登録・更新)', 460),
  ('attendance.view', 'attendance', 'view', '勤怠(参照)', 470),
  ('attendance.edit', 'attendance', 'edit', '勤怠(登録・更新)', 480),
  ('attendance.approve', 'attendance', 'approve', '勤怠(承認)', 490),
  ('employees.view', 'employees', 'view', '社員(参照)', 500),
  ('employees.edit', 'employees', 'edit', '社員(登録・更新)', 510),
  ('reports.view', 'reports', 'view', '経営分析(参照)', 520),
  ('users.view', 'users', 'view', '利用者(参照)', 530),
  ('users.edit', 'users', 'edit', '利用者(登録・更新)', 540),
  ('roles.view', 'roles', 'view', 'ロール・権限(参照)', 550),
  ('roles.edit', 'roles', 'edit', 'ロール・権限(登録・更新)', 560),
  ('settings.view', 'settings', 'view', '自社情報(参照)', 570),
  ('settings.edit', 'settings', 'edit', '自社情報(登録・更新)', 580),
  ('auditLogs.view', 'auditLogs', 'view', '監査ログ(参照)', 590)
) AS v;

-- 一覧にない権限は、付与していても効果がない
DELETE FROM "role_permissions" WHERE "permission" NOT IN (SELECT "code" FROM "permissions");
CREATE INDEX "role_permissions_permission_idx" ON "role_permissions"("permission");
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_fkey" FOREIGN KEY ("permission") REFERENCES "permissions"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 製品と材料の区分を、固定の列挙型からマスタにする
CREATE TABLE "product_categories" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "product_categories_code_key" ON "product_categories"("code");
CREATE UNIQUE INDEX "product_categories_name_key" ON "product_categories"("name");

CREATE TABLE "material_categories" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "material_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "material_categories_code_key" ON "material_categories"("code");
CREATE UNIQUE INDEX "material_categories_name_key" ON "material_categories"("name");

INSERT INTO "product_categories" ("id", "code", "name", "sort_order", "updated_at") VALUES
  (gen_random_uuid(), 'PRECISION_PART', '精密部品', 10, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'SEMI_FINISHED', '半製品', 20, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'JIG', '治具', 30, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'UNIT', 'ユニット・装置', 40, CURRENT_TIMESTAMP);
INSERT INTO "material_categories" ("id", "code", "name", "sort_order", "updated_at") VALUES
  (gen_random_uuid(), 'STEEL', '鋼材', 10, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'STAINLESS', 'ステンレス', 20, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ALUMINUM', 'アルミ', 30, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'COPPER', '銅・真鍮', 40, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'RESIN', '樹脂', 50, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'PURCHASED_PART', '購入部品', 60, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CONSUMABLE', '副資材', 70, CURRENT_TIMESTAMP);

-- 登録済みの区分を引き継ぐ。対応する区分がなければ NOT NULL の設定で止まる
ALTER TABLE "products" ADD COLUMN "category_id" UUID;
UPDATE "products" p SET "category_id" = c."id" FROM "product_categories" c WHERE c."code" = p."category"::text;
ALTER TABLE "products" ALTER COLUMN "category_id" SET NOT NULL, DROP COLUMN "category";
ALTER TABLE "materials" ADD COLUMN "category_id" UUID;
UPDATE "materials" m SET "category_id" = c."id" FROM "material_categories" c WHERE c."code" = m."category"::text;
ALTER TABLE "materials" ALTER COLUMN "category_id" SET NOT NULL, DROP COLUMN "category";
DROP TYPE "ProductCategory";
DROP TYPE "MaterialCategory";

CREATE INDEX "products_category_id_idx" ON "products"("category_id");
CREATE INDEX "materials_category_id_idx" ON "materials"("category_id");
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "materials" ADD CONSTRAINT "materials_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "material_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
