import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Quantity } from "@/components/common/quantity";
import { categoryFilterOptions, listProductCategories } from "@/features/categories/queries";
import { canViewSalesPrice } from "@/features/items/access";
import { listProducts } from "@/features/products/queries";
import { productListSchema } from "@/features/products/schema";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品" };

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const { permissions } = await requirePermission("products.view");
  const params = productListSchema.parse(await searchParams);
  const [{ total, rows }, categories] = await Promise.all([listProducts(params), listProductCategories()]);

  return (
    <DataList
      title="製品"
      description="製造・販売する製品と、その部品構成を管理します。"
      trail={[{ label: "マスタ管理" }]}
      path="/products"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.itemId}
      create={permissions.has("products.edit") && { href: "/products/new", label: "製品を登録" }}
      empty="条件に一致する製品はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "コード・品名・図番・得意先" },
        {
          type: "select",
          name: "category",
          label: "区分",
          options: categoryFilterOptions(categories),
        },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: [
            { value: "active", label: "使用中" },
            { value: "inactive", label: "使用停止" },
            { value: "all", label: "すべて" },
          ],
        },
      ]}
      columns={[
        { label: "コード", sortKey: "code", value: (row) => row.item.code },
        {
          label: "品名",
          sortKey: "name",
          value: (row) => <PrimaryLink href={`/products/${row.itemId}`}>{row.item.name}</PrimaryLink>,
        },
        { label: "区分", value: (row) => row.category.name },
        {
          label: "図番",
          value: (row) => (
            <>
              {row.drawingNumber || "–"}
              {row.revision && (
                <span className="ml-1.5 text-xs text-muted-foreground">改訂{row.revision}</span>
              )}
            </>
          ),
        },
        { label: "得意先", value: (row) => row.customer?.name ?? "–" },
        canViewSalesPrice(permissions) && {
          label: "標準販売単価",
          align: "right",
          value: (row) => <Quantity value={row.standardPrice} unit={`円/${row.item.unit}`} />,
        },
        { label: "製造日数", align: "right", value: (row) => `${row.item.leadTimeDays}日` },
        {
          label: "状態",
          value: (row) => (
            <ActiveBadge isActive={row.item.isActive} activeLabel="使用中" inactiveLabel="使用停止" />
          ),
        },
      ]}
    />
  );
}
