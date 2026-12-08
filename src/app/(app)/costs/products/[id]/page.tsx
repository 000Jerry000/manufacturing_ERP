import type { Metadata } from "next";
import { ColumnChart } from "@/components/common/charts";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { TableCell, TableRow } from "@/components/ui/table";
import { getProductCost, varianceRate } from "@/features/costs/queries";
import { COST_ELEMENT_LABELS } from "@/features/costs/schema";
import { Profit, Variance } from "@/features/costs/variance";
import { roundYen } from "@/features/production/cost";
import { businessToday, formatDecimal, formatYen } from "@/lib/format";
import { formatPercent, percentOf, toDecimal } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品の原価の推移" };

/** グラフに示す製造の件数。多すぎると棒を読み取れない */
const CHART_ORDERS = 12;

const dayOf = (value: Date) => businessToday(value).replaceAll("-", "/");

export default async function ProductCostPage({ params }: PageProps<"/costs/products/[id]">) {
  const { permissions } = await requirePermission("costs.view");
  const product = await findByRouteId(params, getProductCost);
  const { item, history, quantity, unitCost } = product;
  const standardCost = toDecimal(item.standardCost);
  const recent = history.filter((row) => row.unitCost).slice(0, CHART_ORDERS).toReversed();
  const elements = (Object.keys(COST_ELEMENT_LABELS) as (keyof typeof COST_ELEMENT_LABELS)[]).map((key) => ({
    key,
    label: COST_ELEMENT_LABELS[key],
    planned: product.planned[key],
    actual: product.actual[key],
  }));

  return (
    <>
      <PageHeader
        title={`${item.code} ${item.name}`}
        description={`完成した${product.orders}件の製造の原価です。単位あたりの金額は、完成数${formatDecimal(quantity)}${item.unit}で割っています。`}
        trail={[
          { label: "生産管理" },
          { label: "製造原価", href: "/costs" },
          { label: "製品ごと", href: "/costs/products" },
        ]}
      />
      <StatTiles
        stats={[
          {
            label: `${item.unit}あたり実際原価(平均)`,
            value: unitCost ? formatYen(unitCost) : "–",
            note: unitCost && `最も低い製造 ${formatYen(product.minUnitCost!)}、最も高い製造 ${formatYen(product.maxUnitCost!)}`,
          },
          {
            label: "直近の製造",
            value: product.latestUnitCost ? formatYen(product.latestUnitCost) : "–",
            note: unitCost && product.latestUnitCost && `平均との差 ${varianceRate(unitCost, product.latestUnitCost)}`,
          },
          {
            label: "標準原価",
            value: formatYen(standardCost),
            note: unitCost && `平均との差 ${varianceRate(standardCost, unitCost)}`,
            href: permissions.has("products.view") ? `/products/${item.id}` : undefined,
          },
          {
            label: "粗利率",
            value: formatPercent(percentOf(product.profit, product.sales)),
            note: product.sales.isZero()
              ? "販売単価がないため、計算できません"
              : `粗利 ${formatYen(product.profit)}${product.hasEstimate ? "(標準販売単価による分を含む)" : ""}`,
          },
        ]}
      />
      {recent.length > 0 && (
        <div className="mb-5">
          <SectionCard
            title={`${item.unit}あたり原価の推移`}
            description={`直近${recent.length}件の製造を、完成した順に並べています。`}
          >
            <ColumnChart
              title={`${item.unit}あたり原価の推移`}
              unit="円"
              series={[
                { key: "planned", label: "見込み" },
                { key: "actual", label: "実際" },
              ]}
              data={recent.map((row) => ({
                label: row.number,
                planned: Number(row.plannedUnitCost ?? 0),
                actual: Number(row.unitCost),
              }))}
            />
          </SectionCard>
        </div>
      )}
      <TableCard
        title="費目ごとの原価"
        rows={elements}
        rowKey={(row) => row.key}
        empty=""
        columns={[
          { label: "費目", value: (row) => row.label },
          { label: "見込み", align: "right", value: (row) => formatYen(row.planned) },
          { label: "実際", align: "right", value: (row) => formatYen(row.actual) },
          {
            label: "差異",
            align: "right",
            value: (row) => <Variance planned={row.planned} actual={row.actual} withRate />,
          },
          { label: "構成比", align: "right", value: (row) => formatPercent(percentOf(row.actual, product.actualTotal)) },
          {
            label: `${item.unit}あたり`,
            align: "right",
            value: (row) => (quantity.gt(0) ? formatYen(roundYen(row.actual.div(quantity))) : "–"),
          },
        ]}
        footer={
          <TableRow>
            <TableCell>合計</TableCell>
            <TableCell className="text-right tabular-nums">{formatYen(product.plannedTotal)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatYen(product.actualTotal)}</TableCell>
            <TableCell className="text-right">
              <Variance planned={product.plannedTotal} actual={product.actualTotal} withRate />
            </TableCell>
            <TableCell className="text-right tabular-nums">100.0%</TableCell>
            <TableCell className="text-right tabular-nums">{unitCost ? formatYen(unitCost) : "–"}</TableCell>
          </TableRow>
        }
      />
      <TableCard
        className="mt-5"
        title="製造ごとの原価"
        rows={history}
        rowKey={(row) => row.id}
        empty=""
        columns={[
          { label: "製造番号", value: (row) => <PrimaryLink href={`/costs/${row.id}`}>{row.number}</PrimaryLink> },
          { label: "完成日", value: (row) => (row.completedAt ? dayOf(row.completedAt) : "–") },
          {
            label: "完成数",
            align: "right",
            value: (row) => <Quantity value={row.completedQuantity} unit={item.unit} />,
          },
          { label: "材料費", align: "right", value: (row) => formatYen(row.actual.material) },
          { label: "労務費", align: "right", value: (row) => formatYen(row.actual.labor) },
          { label: "経費", align: "right", value: (row) => formatYen(row.actual.overhead) },
          { label: "外注費", align: "right", value: (row) => formatYen(row.actual.outsourcing) },
          { label: "実際原価", align: "right", value: (row) => formatYen(row.actualTotal) },
          { label: "差異", align: "right", value: (row) => <Variance planned={row.plannedTotal} actual={row.actualTotal} /> },
          { label: "単位あたり", align: "right", value: (row) => (row.unitCost ? formatYen(row.unitCost) : "–") },
          {
            label: "粗利(率)",
            align: "right",
            value: ({ sales, profit }) =>
              sales && profit ? <Profit sales={sales.amount} profit={profit} isEstimate={sales.isEstimate} /> : "–",
          },
        ]}
      />
    </>
  );
}
