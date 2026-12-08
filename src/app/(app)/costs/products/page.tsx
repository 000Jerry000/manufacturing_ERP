import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { ListTotals } from "@/components/common/list-totals";
import { Quantity } from "@/components/common/quantity";
import { CostNav } from "@/features/costs/cost-nav";
import { listProductCosts } from "@/features/costs/queries";
import { productCostSchema } from "@/features/costs/schema";
import { Profit, Variance } from "@/features/costs/variance";
import { formatYen } from "@/lib/format";
import { sum, toDecimal } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品ごとの原価" };

export default async function ProductCostsPage({ searchParams }: PageProps<"/costs/products">) {
  await requirePermission("costs.view");
  const params = productCostSchema.parse(await searchParams);
  const rows = await listProductCosts(params);
  const start = (params.page - 1) * params.size;
  const planned = sum(rows.map((row) => row.plannedTotal));
  const actual = sum(rows.map((row) => row.actualTotal));
  const sales = sum(rows.map((row) => row.sales));

  return (
    <DataList
      title="製品ごとの原価"
      description="完成した製造をまとめ、製品1単位あたりの原価を、完成数で加重した平均で示します。途中で中止した製造は含みません。"
      trail={[{ label: "製造原価", href: "/costs" }]}
      path="/costs/products"
      params={params}
      total={rows.length}
      rows={rows.slice(start, start + params.size)}
      rowKey={(row) => row.item.id}
      rowName={(row) => `${row.item.code} ${row.item.name}`}
      empty="この期間に完成した製造はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "製品コード・製品名" },
        { type: "date", name: "from", label: "完成日(から)" },
        { type: "date", name: "to", label: "完成日(まで)" },
      ]}
      columns={[
        {
          label: "製品コード",
          sortKey: "code",
          value: (row) => <PrimaryLink href={`/costs/products/${row.item.id}`}>{row.item.code}</PrimaryLink>,
        },
        { label: "製品名", className: "max-w-56 truncate", value: (row) => row.item.name },
        { label: "製造", align: "right", value: (row) => `${row.orders}件` },
        {
          label: "完成数",
          sortKey: "quantity",
          align: "right",
          value: (row) => <Quantity value={row.quantity} unit={row.item.unit} />,
        },
        { label: "標準原価", align: "right", value: (row) => formatYen(row.item.standardCost) },
        {
          label: "単位あたり実際原価",
          sortKey: "unitCost",
          align: "right",
          value: (row) =>
            row.unitCost ? (
              <>
                {formatYen(row.unitCost)}
                {row.maxUnitCost!.gt(row.minUnitCost!) && (
                  <span className="block text-xs text-muted-foreground">
                    {formatYen(row.minUnitCost!)}〜{formatYen(row.maxUnitCost!)}
                  </span>
                )}
              </>
            ) : (
              "–"
            ),
        },
        {
          label: "標準との差",
          align: "right",
          value: (row) =>
            row.unitCost ? (
              <Variance planned={toDecimal(row.item.standardCost)} actual={row.unitCost} withRate />
            ) : (
              "–"
            ),
        },
        {
          label: "見込みとの差異",
          sortKey: "variance",
          align: "right",
          value: (row) => <Variance planned={row.plannedTotal} actual={row.actualTotal} withRate />,
        },
        {
          label: "粗利(率)",
          sortKey: "profit",
          align: "right",
          value: (row) =>
            row.sales.isZero() ? "–" : <Profit sales={row.sales} profit={row.profit} isEstimate={row.hasEstimate} />,
        },
      ]}
      summary={
        <ListTotals
          items={[
            ["実際原価", formatYen(actual)],
            ["差異", <Variance key="variance" planned={planned} actual={actual} withRate />],
            !sales.isZero() && [
              "粗利",
              <Profit
                key="profit"
                sales={sales}
                profit={sum(rows.map((row) => row.profit))}
                isEstimate={rows.some((row) => row.hasEstimate)}
              />,
            ],
          ]}
        />
      }
    >
      <CostNav current="/costs/products" />
    </DataList>
  );
}
