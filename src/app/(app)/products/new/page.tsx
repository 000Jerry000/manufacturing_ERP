import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { ProductForm } from "@/features/products/product-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品の登録" };

export default async function NewProductPage() {
  await requirePermission("products.edit");
  return (
    <>
      <PageHeader
        title="製品の登録"
        description="部品構成は、製品を登録したあとに詳細画面から設定します。"
        trail={[{ label: "マスタ管理" }, { label: "製品", href: "/products" }]}
      />
      <ProductForm
        defaultValues={{
          code: "",
          name: "",
          category: "PRECISION_PART",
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
