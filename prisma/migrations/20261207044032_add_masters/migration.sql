-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('REGULAR', 'CONTRACT', 'PART_TIME', 'TEMPORARY');

-- CreateEnum
CREATE TYPE "TaxRounding" AS ENUM ('FLOOR', 'ROUND', 'CEIL');

-- CreateEnum
CREATE TYPE "SalesRecognition" AS ENUM ('SHIPMENT', 'ACCEPTANCE');

-- CreateEnum
CREATE TYPE "SupplierCategory" AS ENUM ('MATERIAL', 'PARTS', 'SUBCONTRACT');

-- CreateEnum
CREATE TYPE "ItemType" AS ENUM ('PRODUCT', 'MATERIAL');

-- CreateEnum
CREATE TYPE "ProductCategory" AS ENUM ('PRECISION_PART', 'SEMI_FINISHED', 'JIG', 'UNIT');

-- CreateEnum
CREATE TYPE "MaterialCategory" AS ENUM ('STEEL', 'STAINLESS', 'ALUMINUM', 'COPPER', 'RESIN', 'PURCHASED_PART', 'CONSUMABLE');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "employee_id" UUID;

-- CreateTable
CREATE TABLE "number_sequences" (
    "key" VARCHAR(40) NOT NULL,
    "last_value" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "number_sequences_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "name_kana" VARCHAR(100) NOT NULL,
    "department_id" UUID NOT NULL,
    "position" VARCHAR(50) NOT NULL DEFAULT '',
    "employment_type" "EmploymentType" NOT NULL,
    "hire_date" DATE NOT NULL,
    "retirement_date" DATE,
    "email" VARCHAR(254) NOT NULL DEFAULT '',
    "phone" VARCHAR(20) NOT NULL DEFAULT '',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "name_kana" VARCHAR(100) NOT NULL,
    "postal_code" VARCHAR(8) NOT NULL,
    "address" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "fax" VARCHAR(20) NOT NULL DEFAULT '',
    "email" VARCHAR(254) NOT NULL DEFAULT '',
    "contact_department" VARCHAR(50) NOT NULL DEFAULT '',
    "contact_name" VARCHAR(100) NOT NULL DEFAULT '',
    "sales_rep_id" UUID,
    "closing_day" INTEGER NOT NULL,
    "payment_month_offset" INTEGER NOT NULL,
    "payment_day" INTEGER NOT NULL,
    "tax_rounding" "TaxRounding" NOT NULL DEFAULT 'FLOOR',
    "sales_recognition" "SalesRecognition" NOT NULL DEFAULT 'SHIPMENT',
    "credit_limit" DECIMAL(14,0),
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "name_kana" VARCHAR(100) NOT NULL,
    "category" "SupplierCategory" NOT NULL,
    "postal_code" VARCHAR(8) NOT NULL,
    "address" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "fax" VARCHAR(20) NOT NULL DEFAULT '',
    "email" VARCHAR(254) NOT NULL DEFAULT '',
    "contact_department" VARCHAR(50) NOT NULL DEFAULT '',
    "contact_name" VARCHAR(100) NOT NULL DEFAULT '',
    "invoice_registration_number" VARCHAR(14),
    "closing_day" INTEGER NOT NULL,
    "payment_month_offset" INTEGER NOT NULL,
    "payment_day" INTEGER NOT NULL,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" UUID NOT NULL,
    "type" "ItemType" NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,
    "standard_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "safety_stock" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "lead_time_days" INTEGER NOT NULL DEFAULT 0,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "item_id" UUID NOT NULL,
    "item_type" "ItemType" NOT NULL DEFAULT 'PRODUCT',
    "category" "ProductCategory" NOT NULL,
    "drawing_number" VARCHAR(50) NOT NULL DEFAULT '',
    "revision" VARCHAR(10) NOT NULL DEFAULT '',
    "customer_id" UUID,
    "standard_price" DECIMAL(14,2) NOT NULL DEFAULT 0,

    CONSTRAINT "products_pkey" PRIMARY KEY ("item_id")
);

-- CreateTable
CREATE TABLE "materials" (
    "item_id" UUID NOT NULL,
    "item_type" "ItemType" NOT NULL DEFAULT 'MATERIAL',
    "category" "MaterialCategory" NOT NULL,
    "grade" VARCHAR(50) NOT NULL DEFAULT '',
    "dimensions" VARCHAR(100) NOT NULL DEFAULT '',
    "default_supplier_id" UUID,
    "order_lot" DECIMAL(14,3) NOT NULL DEFAULT 1,

    CONSTRAINT "materials_pkey" PRIMARY KEY ("item_id")
);

-- CreateTable
CREATE TABLE "bom_lines" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "component_item_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "quantity" DECIMAL(14,4) NOT NULL,
    "loss_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "notes" VARCHAR(200) NOT NULL DEFAULT '',

    CONSTRAINT "bom_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "departments_name_key" ON "departments"("name");

-- CreateIndex
CREATE UNIQUE INDEX "employees_code_key" ON "employees"("code");

-- CreateIndex
CREATE INDEX "employees_department_id_idx" ON "employees"("department_id");

-- CreateIndex
CREATE INDEX "employees_name_kana_idx" ON "employees"("name_kana");

-- CreateIndex
CREATE UNIQUE INDEX "customers_code_key" ON "customers"("code");

-- CreateIndex
CREATE INDEX "customers_name_kana_idx" ON "customers"("name_kana");

-- CreateIndex
CREATE INDEX "customers_sales_rep_id_idx" ON "customers"("sales_rep_id");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_code_key" ON "suppliers"("code");

-- CreateIndex
CREATE INDEX "suppliers_name_kana_idx" ON "suppliers"("name_kana");

-- CreateIndex
CREATE UNIQUE INDEX "items_code_key" ON "items"("code");

-- CreateIndex
CREATE INDEX "items_type_is_active_idx" ON "items"("type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "items_id_type_key" ON "items"("id", "type");

-- CreateIndex
CREATE INDEX "products_customer_id_idx" ON "products"("customer_id");

-- CreateIndex
CREATE INDEX "products_drawing_number_idx" ON "products"("drawing_number");

-- CreateIndex
CREATE UNIQUE INDEX "products_item_id_item_type_key" ON "products"("item_id", "item_type");

-- CreateIndex
CREATE INDEX "materials_default_supplier_id_idx" ON "materials"("default_supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "materials_item_id_item_type_key" ON "materials"("item_id", "item_type");

-- CreateIndex
CREATE INDEX "bom_lines_component_item_id_idx" ON "bom_lines"("component_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "bom_lines_product_id_component_item_id_key" ON "bom_lines"("product_id", "component_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_employee_id_key" ON "users"("employee_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_sales_rep_id_fkey" FOREIGN KEY ("sales_rep_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_item_id_item_type_fkey" FOREIGN KEY ("item_id", "item_type") REFERENCES "items"("id", "type") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "materials" ADD CONSTRAINT "materials_item_id_item_type_fkey" FOREIGN KEY ("item_id", "item_type") REFERENCES "items"("id", "type") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "materials" ADD CONSTRAINT "materials_default_supplier_id_fkey" FOREIGN KEY ("default_supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("item_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_component_item_id_fkey" FOREIGN KEY ("component_item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============================================================
-- Prisma スキーマでは表現できない制約
-- ============================================================

-- 締日・支払日は 1〜28 日または末日(31)。29・30 日は月によって存在しないため認めない
ALTER TABLE "customers" ADD CONSTRAINT "customers_payment_terms" CHECK (
  ("closing_day" BETWEEN 1 AND 28 OR "closing_day" = 31)
  AND ("payment_day" BETWEEN 1 AND 28 OR "payment_day" = 31)
  AND "payment_month_offset" BETWEEN 0 AND 6
);
ALTER TABLE "customers" ADD CONSTRAINT "customers_credit_limit" CHECK ("credit_limit" >= 0);

ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_payment_terms" CHECK (
  ("closing_day" BETWEEN 1 AND 28 OR "closing_day" = 31)
  AND ("payment_day" BETWEEN 1 AND 28 OR "payment_day" = 31)
  AND "payment_month_offset" BETWEEN 0 AND 6
);
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_registration_number" CHECK ("invoice_registration_number" ~ '^T[0-9]{13}$');

ALTER TABLE "employees" ADD CONSTRAINT "employees_retirement_date" CHECK ("retirement_date" >= "hire_date");

ALTER TABLE "items" ADD CONSTRAINT "items_non_negative" CHECK (
  "standard_cost" >= 0 AND "safety_stock" >= 0 AND "lead_time_days" >= 0
);

-- 製品に材料の品目を、材料に製品の品目をひも付けられないようにする
ALTER TABLE "products" ADD CONSTRAINT "products_item_type" CHECK ("item_type" = 'PRODUCT');
ALTER TABLE "products" ADD CONSTRAINT "products_standard_price" CHECK ("standard_price" >= 0);
ALTER TABLE "materials" ADD CONSTRAINT "materials_item_type" CHECK ("item_type" = 'MATERIAL');
ALTER TABLE "materials" ADD CONSTRAINT "materials_order_lot" CHECK ("order_lot" > 0);

ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_values" CHECK (
  "quantity" > 0 AND "loss_rate" >= 0 AND "loss_rate" < 100
);
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_not_self" CHECK ("product_id" <> "component_item_id");
