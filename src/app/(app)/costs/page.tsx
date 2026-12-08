import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { ListTotals } from "@/components/common/list-totals";
import { Quantity } from "@/components/common/quantity";
import { CostNav } from "@/features/costs/cost-nav";
import { listCosts } from "@/features/costs/queries";
import { COST_STATUS_LABELS, costListSchema } from "@/features/costs/schema";
import { Profit, Variance } from "@/features/costs/variance";
import { ProductionStatusBadge } from "@/features/production/production-status";
import { optionsOf } from "@/lib/fields";
import { businessToday, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製造原価" };

export default async function CostsPage({ searchParams }: PageProps<"/costs">) {
  await requirePermission("costs.view");
  const params = costListSchema.parse(await searchParams);
  const { total, rows, summary } = await listCosts(params);

  return (
    <DataList
      title="製造原価"
      description="製造指示ごとに、計画したときの見込み原価と、実際にかかった原価を比べます。「*」は、標準販売単価で計算した粗利です。"
      path="/costs"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      empty="条件に一致する製造指示はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "製造番号・製品・得意先" },
        { type: "select", name: "status", label: "状態", options: optionsOf(COST_STATUS_LABELS) },
        { type: "date", name: "from", label: "完成日(から)" },
        { type: "date", name: "to", label: "完成日(まで)" },
      ]}
      columns={[
        {
          label: "製造番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/costs/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <ProductionStatusBadge status={row.status} /> },
        { label: "製品", className: "max-w-52 truncate", value: (row) => `${row.item.code} ${row.item.name}` },
        {
          label: "完成日",
          sortKey: "completedAt",
          value: (row) => (row.completedAt ? businessToday(row.completedAt).replaceAll("-", "/") : "–"),
        },
        {
          label: "完成数",
          align: "right",
          value: (row) => <Quantity value={row.completedQuantity} unit={row.item.unit} />,
        },
        { label: "見込み原価", align: "right", value: (row) => formatYen(row.plannedTotal) },
        { label: "実際原価", sortKey: "actualTotal", align: "right", value: (row) => formatYen(row.actualTotal) },
        {
          label: "差異",
          sortKey: "variance",
          align: "right",
          value: (row) => <Variance planned={row.plannedTotal} actual={row.actualTotal} withRate />,
        },
        {
          label: "単位あたり",
          sortKey: "unitCost",
          align: "right",
          value: (row) => (row.unitCost ? `${formatYen(row.unitCost)}/${row.item.unit}` : "–"),
        },
        {
          label: "粗利(率)",
          sortKey: "profit",
          align: "right",
          value: ({ sales, profit }) =>
            sales && profit ? <Profit sales={sales.amount} profit={profit} isEstimate={sales.isEstimate} /> : "–",
        },
      ]}
      summary={
        <ListTotals
          items={[
            ["見込み", formatYen(summary.planned)],
            ["実際", formatYen(summary.actual)],
            ["差異", <Variance key="variance" planned={summary.planned} actual={summary.actual} withRate />],
            !summary.sales.isZero() && [
              "粗利",
              <Profit key="profit" sales={summary.sales} profit={summary.profit} isEstimate={summary.hasEstimate} />,
            ],
          ]}
        />
      }
    >
      <CostNav current="/costs" />
    </DataList>
  );
}
