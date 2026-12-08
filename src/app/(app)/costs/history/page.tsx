import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { costStateOf } from "@/features/costs/columns";
import { CostNav } from "@/features/costs/cost-nav";
import { confirmedUnitCost, listCostHistory } from "@/features/costs/queries";
import { COST_HISTORY_STATES, costHistorySchema } from "@/features/costs/schema";
import { filterOptionsOf } from "@/lib/fields";
import { formatDateTime, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "原価の確定の記録" };

export default async function CostHistoryPage({ searchParams }: PageProps<"/costs/history">) {
  await requirePermission("costs.view");
  const params = costHistorySchema.parse(await searchParams);
  const { total, rows } = await listCostHistory(params);

  return (
    <DataList
      title="原価の確定の記録"
      description="製造の完成か中止のときに確定した原価です。あとから単価を変えても、ここに記録した金額は変わりません。"
      trail={[{ label: "製造原価", href: "/costs" }]}
      path="/costs/history"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.productionOrder.number}
      rowClassName={(row) => (row.cancelledAt ? "text-muted-foreground" : undefined)}
      empty="条件に一致する記録はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "製造番号・製品" },
        { type: "select", name: "state", label: "状態", options: filterOptionsOf(COST_HISTORY_STATES) },
        { type: "date", name: "from", label: "確定日(から)" },
        { type: "date", name: "to", label: "確定日(まで)" },
      ]}
      columns={[
        { label: "確定日時", sortKey: "confirmedAt", value: (row) => formatDateTime(row.confirmedAt) },
        {
          label: "製造番号",
          sortKey: "number",
          value: ({ productionOrder }) => (
            <PrimaryLink href={`/costs/${productionOrder.id}`}>{productionOrder.number}</PrimaryLink>
          ),
        },
        {
          label: "状態",
          value: (row) => (
            <>
              <StatusBadge tone={row.cancelledAt ? "neutral" : "success"}>{COST_HISTORY_STATES[costStateOf(row)]}</StatusBadge>
              {row.cancelledAt && (
                <span className="block text-xs text-muted-foreground">{formatDateTime(row.cancelledAt)}</span>
              )}
            </>
          ),
        },
        {
          label: "製品",
          className: "max-w-56 truncate",
          value: ({ productionOrder: { item } }) => `${item.code} ${item.name}`,
        },
        {
          label: "完成数",
          align: "right",
          value: (row) => <Quantity value={row.completedQuantity} unit={row.productionOrder.item.unit} />,
        },
        { label: "材料費", align: "right", value: (row) => formatYen(row.materialCost) },
        { label: "労務費", align: "right", value: (row) => formatYen(row.laborCost) },
        { label: "経費", align: "right", value: (row) => formatYen(row.overheadCost) },
        { label: "外注費", align: "right", value: (row) => formatYen(row.outsourcingCost) },
        { label: "実際原価", sortKey: "totalCost", align: "right", value: (row) => formatYen(row.totalCost) },
        {
          label: "単位あたり",
          align: "right",
          value: (row) => {
            const unitCost = confirmedUnitCost(row);
            return (
              <>
                {unitCost ? formatYen(unitCost) : "–"}
                <span className="block text-xs text-muted-foreground">標準 {formatYen(row.standardCost)}</span>
              </>
            );
          },
        },
      ]}
    >
      <CostNav current="/costs/history" />
    </DataList>
  );
}
