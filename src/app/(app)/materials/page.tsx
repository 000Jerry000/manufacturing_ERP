import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { bulkActivation } from "@/components/common/bulk-actions";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Quantity } from "@/components/common/quantity";
import { categoryFilterOptions, listMaterialCategories } from "@/features/categories/queries";
import { canViewMaterialCost } from "@/features/items/access";
import { resumeMaterialsAction, stopMaterialsAction } from "@/features/materials/actions";
import { listMaterials } from "@/features/materials/queries";
import { materialListSchema } from "@/features/materials/schema";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "材料" };

export default async function MaterialsPage({ searchParams }: PageProps<"/materials">) {
  const { permissions } = await requirePermission("materials.view");
  const params = materialListSchema.parse(await searchParams);
  const [{ total, rows }, categories] = await Promise.all([listMaterials(params), listMaterialCategories()]);

  return (
    <DataList
      title="材料"
      description="製造に使う素材・購入部品・副資材と、調達条件を管理します。"
      path="/materials"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.itemId}
      rowName={(row) => `${row.item.code} ${row.item.name}`}
      bulkActions={bulkActivation(permissions.has("materials.edit"), {
        stop: stopMaterialsAction,
        resume: resumeMaterialsAction,
      })}
      create={permissions.has("materials.edit") && { href: "/materials/new", label: "材料を登録" }}
      empty="条件に一致する材料はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "コード・品名・材質・寸法・仕入先" },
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
          value: (row) => <PrimaryLink href={`/materials/${row.itemId}`}>{row.item.name}</PrimaryLink>,
        },
        {
          label: "状態",
          value: (row) => (
            <ActiveBadge isActive={row.item.isActive} activeLabel="使用中" inactiveLabel="使用停止" />
          ),
        },
        { label: "区分", value: (row) => row.category.name },
        { label: "材質", value: (row) => row.grade || "–" },
        { label: "形状・寸法", value: (row) => row.dimensions || "–" },
        { label: "標準仕入先", value: (row) => row.defaultSupplier?.name ?? "–" },
        canViewMaterialCost(permissions) && {
          label: "標準仕入単価",
          align: "right",
          value: (row) => <Quantity value={row.item.standardCost} unit={`円/${row.item.unit}`} />,
        },
        {
          label: "安全在庫",
          align: "right",
          value: (row) => <Quantity value={row.item.safetyStock} unit={row.item.unit} />,
        },
      ]}
    />
  );
}
