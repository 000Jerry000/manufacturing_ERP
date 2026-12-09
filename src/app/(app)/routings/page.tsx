import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { StatusBadge } from "@/components/common/status-badge";
import { categoryFilterOptions, listProductCategories } from "@/features/categories/queries";
import { listActiveProcesses } from "@/features/processes/queries";
import { routeText } from "@/features/routings/columns";
import { listRoutings } from "@/features/routings/queries";
import { routingListSchema } from "@/features/routings/schema";
import { formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "工程順序" };

export default async function RoutingsPage({ searchParams }: PageProps<"/routings">) {
  const { permissions } = await requirePermission("products.view");
  const params = routingListSchema.parse(await searchParams);
  const [{ total, rows }, categories, processes] = await Promise.all([
    listRoutings(params),
    listProductCategories(),
    listActiveProcesses(),
  ]);

  return (
    <DataList
      title="工程順序"
      description="製品ごとに、作業する工程の順番と標準の時間を管理します。"
      path="/routings"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.itemId}
      rowName={(row) => `${row.item.code} ${row.item.name}`}
      empty="条件に一致する製品はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "製品コード・品名・図番" },
        { type: "select", name: "category", label: "区分", options: categoryFilterOptions(categories) },
        {
          type: "select",
          name: "process",
          label: "通る工程",
          options: [
            { value: "ALL", label: "すべて" },
            ...processes.map((row) => ({ value: row.id, label: row.name })),
          ],
        },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: [
            { value: "active", label: "使用中の製品" },
            { value: "NONE", label: "工程が未登録" },
            { value: "all", label: "すべて" },
          ],
        },
      ]}
      columns={[
        { label: "コード", sortKey: "code", value: (row) => row.item.code },
        {
          label: "製品",
          sortKey: "name",
          value: (row) => <PrimaryLink href={`/routings/${row.itemId}`}>{row.item.name}</PrimaryLink>,
        },
        { label: "区分", value: (row) => row.category.name },
        {
          label: "版",
          value: (row) =>
            row.steps.length > 0 ? (
              `第${row.routing!.revision}版`
            ) : permissions.has("products.edit") ? (
              <PrimaryLink href={`/products/${row.itemId}/routing`}>登録する</PrimaryLink>
            ) : (
              <StatusBadge tone="warning">未登録</StatusBadge>
            ),
        },
        { label: "工程", className: "min-w-72 whitespace-normal", value: (row) => routeText(row.steps) || "–" },
        {
          label: "段取り",
          align: "right",
          value: (row) => (row.steps.length > 0 ? `${formatDecimal(row.setupMinutes)}分` : "–"),
        },
        {
          label: "加工(1つあたり)",
          align: "right",
          value: (row) => (row.steps.length > 0 ? `${formatDecimal(row.runMinutes)}分` : "–"),
        },
      ]}
    />
  );
}
