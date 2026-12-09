import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { StatusBadge } from "@/components/common/status-badge";
import { listBoms } from "@/features/boms/queries";
import { bomListSchema } from "@/features/boms/schema";
import { categoryFilterOptions, listProductCategories } from "@/features/categories/queries";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "部品構成" };

export default async function BomsPage({ searchParams }: PageProps<"/boms">) {
  await requirePermission("products.view");
  const params = bomListSchema.parse(await searchParams);
  const [{ total, rows }, categories] = await Promise.all([listBoms(params), listProductCategories()]);

  return (
    <DataList
      title="部品構成"
      description="製品ごとの部品構成表(BOM)の版と、適用する期間を管理します。"
      path="/boms"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.itemId}
      rowName={(row) => `${row.item.code} ${row.item.name}`}
      empty="条件に一致する製品はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "製品コード・品名・図番・部材コード" },
        { type: "select", name: "category", label: "区分", options: categoryFilterOptions(categories) },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: [
            { value: "active", label: "使用中の製品" },
            { value: "FUTURE", label: "適用前の版がある" },
            { value: "NONE", label: "構成が未登録" },
            { value: "all", label: "すべて" },
          ],
        },
      ]}
      columns={[
        { label: "コード", sortKey: "code", value: (row) => row.item.code },
        {
          label: "製品",
          sortKey: "name",
          value: (row) => <PrimaryLink href={`/boms/${row.itemId}`}>{row.item.name}</PrimaryLink>,
        },
        { label: "区分", value: (row) => row.category.name },
        { label: "図番", value: (row) => row.drawingNumber || "–" },
        {
          label: "使用中の版",
          value: (row) =>
            row.current ? `第${row.current.revision}版` : <StatusBadge tone="warning">未登録</StatusBadge>,
        },
        { label: "適用開始日", value: (row) => (row.current ? formatDate(row.current.effectiveFrom) : "–") },
        { label: "部材", align: "right", value: (row) => (row.current ? `${row.current._count.lines}点` : "–") },
        {
          label: "次の版",
          value: (row) =>
            row.next ? (
              <span className="inline-flex items-center gap-2">
                <StatusBadge tone="info">{`第${row.next.revision}版`}</StatusBadge>
                {formatDate(row.next.effectiveFrom)}から
              </span>
            ) : (
              "–"
            ),
        },
      ]}
    />
  );
}
