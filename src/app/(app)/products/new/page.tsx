import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { categoryOptions, listProductCategories } from "@/features/categories/queries";
import { ProductForm } from "@/features/products/product-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品の登録" };

export default async function NewProductPage() {
  await requirePermission("products.edit");
  const categories = categoryOptions(await listProductCategories());
  return (
    <>
      <PageHeader
        title="製品の登録"
        description="部品構成は、製品を登録したあとに詳細画面から設定します。"
        trail={[{ label: "マスタ管理" }, { label: "製品", href: "/products" }]}
      />
      <ProductForm
        categories={categories}
        defaultValues={{
          code: "",
          name: "",
          categoryId: categories[0]?.value ?? "",
          drawingNumber: "",
          revision: "",
          customerId: "",
          unit: "個",
          standardPrice: "0",
          standardCost: "0",
          leadTimeDays: "14",
          safetyStock: "0",
          notes: "",
        }}
      />
    </>
  );
}
