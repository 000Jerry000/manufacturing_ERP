import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { listStocktakes, progressOf } from "@/features/stocktakes/queries";
import { STOCKTAKE_STATUS, stocktakeListSchema } from "@/features/stocktakes/schema";
import { StocktakeStatusBadge } from "@/features/stocktakes/stocktake-status";
import { statusFilterOptions } from "@/lib/fields";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "棚卸" };

export default async function StocktakesPage({ searchParams }: PageProps<"/stocktakes">) {
  const { permissions } = await requirePermission("stocktakes.view");
  const params = stocktakeListSchema.parse(await searchParams);
  const { total, rows } = await listStocktakes(params);

  return (
    <DataList
      title="棚卸"
      description="倉庫ごとに現物を数え、帳簿との差異を承認を経て在庫に反映します。"
      path="/stocktakes"
      params={params}
      total={total}
      rows={rows.map((row) => ({ ...row, progress: progressOf(row.lines) }))}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.number} ${row.warehouse.name}`}
      create={permissions.has("stocktakes.edit") && { href: "/stocktakes/new", label: "棚卸を始める" }}
      empty="条件に一致する棚卸はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "棚卸番号・倉庫" },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(STOCKTAKE_STATUS) },
        { type: "date", name: "from", label: "棚卸日(から)" },
        { type: "date", name: "to", label: "棚卸日(まで)" },
      ]}
      columns={[
        {
          label: "棚卸番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/stocktakes/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <StocktakeStatusBadge status={row.status} /> },
        { label: "棚卸日", sortKey: "countDate", value: (row) => formatDate(row.countDate) },
        { label: "倉庫", value: (row) => row.warehouse.name },
        { label: "品目の数", align: "right", value: (row) => `${row.progress.total}件` },
        { label: "入力済", align: "right", value: (row) => `${row.progress.counted}件` },
        { label: "差異あり", align: "right", value: (row) => `${row.progress.different}件` },
        { label: "登録者", value: (row) => row.createdBy?.name ?? "–" },
      ]}
    />
  );
}
