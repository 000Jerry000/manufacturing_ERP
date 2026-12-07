import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { categoryOptions, listProductCategories } from "@/features/categories/queries";
import type { UNITS } from "@/features/items/schema";
import { ProductForm } from "@/features/products/product-form";
import { getProduct } from "@/features/products/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品の編集" };

export default async function EditProductPage({ params }: PageProps<"/products/[id]/edit">) {
  await requirePermission("products.edit");
  const { item, ...product } = await findByRouteId(params, getProduct);
  return (
    <>
      <PageHeader
        title="製品の編集"
        trail={[
          { label: "マスタ管理" },
          { label: "製品", href: "/products" },
          { label: item.name, href: `/products/${item.id}` },
        ]}
      />
      <ProductForm
        categories={categoryOptions(await listProductCategories(), product.categoryId)}
        editing={{ id: item.id, version: item.version }}
        customer={product.customer}
        defaultValues={{
          code: item.code,
          name: item.name,
          categoryId: product.categoryId,
          drawingNumber: product.drawingNumber,
          revision: product.revision,
          customerId: product.customerId ?? "",
          unit: item.unit as (typeof UNITS)[number],
          standardPrice: product.standardPrice.toString(),
          standardCost: item.standardCost.toString(),
          leadTimeDays: String(item.leadTimeDays),
          safetyStock: item.safetyStock.toString(),
          notes: item.notes,
        }}
      />
    </>
  );
}
