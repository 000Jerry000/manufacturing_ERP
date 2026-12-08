import type { Metadata } from "next";
import { DataList } from "@/components/common/data-list";
import { listRateHistory } from "@/features/cost-rates/queries";
import { RateStateBadge } from "@/features/cost-rates/rate-state";
import { RATE_KIND_LABELS, effectiveFromLabel, rateHistorySchema } from "@/features/cost-rates/schema";
import { CostNav } from "@/features/costs/cost-nav";
import { filterOptionsOf } from "@/lib/fields";
import { formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "単価の履歴" };

export default async function RateHistoryPage({ searchParams }: PageProps<"/costs/rates/history">) {
  await requirePermission("costs.view");
  const params = rateHistorySchema.parse(await searchParams);
  const { total, rows } = await listRateHistory(params);

  return (
    <DataList
      title="単価の履歴"
      description="工程と社員の時間単価の、これまでの改定です。"
      trail={[{ label: "製造原価", href: "/costs" }]}
      path="/costs/rates/history"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.code} ${row.name}`}
      empty="条件に一致する単価はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "コード・名称" },
        { type: "select", name: "kind", label: "種類", options: filterOptionsOf(RATE_KIND_LABELS) },
      ]}
      columns={[
        { label: "適用開始日", sortKey: "effectiveFrom", value: (row) => effectiveFromLabel(row.effectiveFrom) },
        { label: "種類", value: (row) => RATE_KIND_LABELS[row.kind] },
        { label: "コード", sortKey: "code", value: (row) => row.code },
        { label: "名称", className: "font-medium", value: (row) => row.name },
        { label: "労務費", align: "right", value: (row) => `${formatDecimal(row.laborRate)}円/時` },
        {
          label: "経費",
          align: "right",
          value: (row) => (row.overheadRate ? `${formatDecimal(row.overheadRate)}円/時` : "–"),
        },
        { label: "状態", value: (row) => <RateStateBadge row={row} /> },
        { label: "備考", className: "max-w-64 truncate", value: (row) => row.notes || "–" },
        { label: "登録した人", value: (row) => row.createdBy?.name ?? "–" },
      ]}
    >
      <CostNav current="/costs/rates/history" />
    </DataList>
  );
}
