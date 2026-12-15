import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { type ChartPoint, type ChartSeries, BreakdownChart } from "@/components/common/charts";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { StatusBadge } from "@/components/common/status-badge";
import { Input } from "@/components/ui/input";
import { TableCell, TableRow } from "@/components/ui/table";
import { canViewLaborCost } from "@/features/items/access";
import { SUMMARY_PERMISSIONS } from "@/features/order-summary/access";
import {
  type OrderSummaryRow,
  type WorkTimeRow,
  addOrderSummaries,
  addWorkTimes,
  internalCostOf,
  summarizeOrders,
  summaryPeriod,
  summarySchema,
  workTimesBy,
} from "@/features/order-summary/queries";
import { yen } from "@/features/reports/display";
import { hoursOf, hoursText, rangeText } from "@/features/work-logs/summary";
import { formatCount } from "@/lib/format";
import { formatPercent, percentOf } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "工数と原価の集計" };

const PATH = "/summary";
/** グラフに示す数。残りは、下の表で確かめる */
const TOP = 10;

const TIME_SERIES: readonly ChartSeries[] = [
  { key: "setup", label: "段取り" },
  { key: "run", label: "加工" },
  { key: "inspection", label: "検査" },
  { key: "rework", label: "手直し" },
];
const COST_SERIES: readonly ChartSeries[] = [
  { key: "material", label: "材料費" },
  { key: "internal", label: "社内加工費" },
  { key: "outsourcing", label: "外注費" },
  { key: "profit", label: "利益" },
];

const timePoint = (row: WorkTimeRow): ChartPoint => ({
  label: row.name,
  setup: Number(hoursOf(row.setup)),
  run: Number(hoursOf(row.run)),
  inspection: Number(hoursOf(row.inspection)),
  rework: Number(hoursOf(row.rework)),
  end: hoursText(row.total),
});

const costPoint = (row: OrderSummaryRow): ChartPoint => ({
  label: row.number,
  note: row.subject,
  material: row.material.toNumber(),
  internal: internalCostOf(row).toNumber(),
  outsourcing: row.outsourcing.toNumber(),
  profit: row.profit!.toNumber(),
  end: `利益 ${yen(row.profit!)}`,
});

const hours = (minutes: number) => (minutes === 0 ? "–" : Number(hoursOf(minutes)).toFixed(1));
const topText = (count: number) => (count > TOP ? `時間の長い${TOP}件。すべては下の表にあります` : undefined);

export default async function SummaryPage({ searchParams }: PageProps<"/summary">) {
  const { permissions } = await requireUser();
  if (!SUMMARY_PERMISSIONS.some((permission) => permissions.has(permission))) forbidden();
  const params = summarySchema.parse(await searchParams);
  const period = summaryPeriod(params);
  const filter = { q: params.q, ...period };
  const showCost = canViewLaborCost(permissions);
  const [products, employees, orders] = await Promise.all([
    workTimesBy("PRODUCT", filter),
    workTimesBy("EMPLOYEE", filter),
    showCost ? summarizeOrders(filter) : [],
  ]);
  const times = addWorkTimes(employees);
  const totals = addOrderSummaries(orders);
  const finished = orders.filter((row) => row.profit);
  const share = (minutes: number) => `全体の ${formatPercent(percentOf(minutes, times.total))}`;

  const timeTable = (table: "products" | "employees", rows: WorkTimeRow[]) => {
    const isProduct = table === "products";
    const title = isProduct ? "製品別の作業時間" : "担当者別の作業時間";
    const name = (row: WorkTimeRow) => `${row.code} ${row.name}`;
    const number = (value: string) => <TableCell className="text-right tabular-nums">{value}</TableCell>;
    return (
      <TableCard
        title={`${title}(${rows.length}件)`}
        aside={<ExportButtons size="sm" label={title} path={`${PATH}/export`} params={{ ...params, table }} />}
        rows={rows}
        rowKey={(row) => row.id}
        empty="この期間の作業実績はありません。"
        columns={[
          {
            label: isProduct ? "製品" : "担当者",
            value: (row) =>
              isProduct ? (
                <RelatedLink href={`/products/${row.id}`} allowed={permissions.has("products.view")}>
                  {name(row)}
                </RelatedLink>
              ) : (
                name(row)
              ),
          },
          { label: "指示書", align: "right", value: (row) => `${formatCount(row.orders)}件` },
          { label: "段取り", align: "right", value: (row) => hours(row.setup) },
          { label: "加工", align: "right", value: (row) => hours(row.run) },
          { label: "検査", align: "right", value: (row) => hours(row.inspection) },
          { label: "手直し", align: "right", value: (row) => hours(row.rework) },
          { label: "合計", align: "right", value: (row) => <strong>{hours(row.total)}</strong> },
          showCost && { label: "労務費", align: "right", value: (row) => yen(row.labor) },
        ]}
        footer={
          <TableRow>
            <TableCell>合計</TableCell>
            <TableCell />
            {number(hours(times.setup))}
            {number(hours(times.run))}
            {number(hours(times.inspection))}
            {number(hours(times.rework))}
            {number(hours(times.total))}
            {showCost && number(yen(times.labor))}
          </TableRow>
        }
      />
    );
  };

  return (
    <>
      <PageHeader
        title="工数と原価の集計"
        description={`段取り・加工・検査の時間を製品別と担当者別に、原価と利益を受注別に集計します。${rangeText(period)}`}
      />
      <FilterBar pathname={PATH} state={params} keep={[]} submitLabel="集計">
        <FilterField id="q" label="受注番号・指示書番号・製品・得意先・担当者">
          <Input id="q" name="q" defaultValue={params.q} className="w-72" />
        </FilterField>
        <FilterField id="from" label="作業日(から)">
          <Input id="from" name="from" type="date" defaultValue={period.from} />
        </FilterField>
        <FilterField id="to" label="作業日(まで)">
          <Input id="to" name="to" type="date" defaultValue={period.to} />
        </FilterField>
      </FilterBar>

      <StatTiles
        stats={[
          { label: "社内工数の合計", value: hoursText(times.total), note: `${formatCount(employees.length)}名の作業` },
          { label: "段取り", value: hoursText(times.setup), note: share(times.setup) },
          { label: "加工", value: hoursText(times.run), note: share(times.run) },
          { label: "検査", value: hoursText(times.inspection), note: share(times.inspection) },
        ]}
      />
      <div className="mb-4 grid items-start gap-4 xl:grid-cols-2">
        <SectionCard title="製品別の段取り・加工・検査" description={topText(products.length)}>
          <BreakdownChart
            title="製品別の段取り・加工・検査の時間"
            unit="時間"
            series={TIME_SERIES}
            data={products.slice(0, TOP).map(timePoint)}
          />
        </SectionCard>
        <SectionCard title="担当者別の段取り・加工・検査" description={topText(employees.length)}>
          <BreakdownChart
            title="担当者別の段取り・加工・検査の時間"
            unit="時間"
            series={TIME_SERIES}
            data={employees.slice(0, TOP).map(timePoint)}
          />
        </SectionCard>
      </div>

      {showCost && (
        <>
          <StatTiles
            stats={[
              { label: "材料費", value: yen(totals.material), note: `${formatCount(orders.length)}件の受注の合計` },
              { label: "社内加工費", value: yen(totals.internal), note: "労務費と、設備などの経費" },
              { label: "外注費", value: yen(totals.outsourcing), note: "入荷した外注加工の金額" },
              {
                label: "利益",
                value: yen(totals.profit),
                note: `製造の終わった${formatCount(totals.finished)}件。利益率 ${formatPercent(totals.rate)}`,
              },
            ]}
          />
          <div id="orders" className="mb-4 grid scroll-mt-16 gap-4">
            <SectionCard
              title="受注別の原価と利益"
              description={`製造の終わった受注${finished.length > TOP ? `のうち、新しい${TOP}件` : ""}。棒の長さが受注金額です。赤字の受注では、不足する額を左側に示します`}
            >
              <BreakdownChart
                title="受注別の原価と利益"
                unit="円"
                series={COST_SERIES}
                data={finished.slice(0, TOP).map(costPoint)}
                hasScale
              />
            </SectionCard>
            <TableCard
              title={`受注別の原価と利益(${orders.length}件)`}
              aside={
                <ExportButtons
                  size="sm"
                  label="受注別の原価と利益"
                  path={`${PATH}/export`}
                  params={{ ...params, table: "orders" }}
                />
              }
              rows={orders}
              rowKey={(row) => row.id}
              empty="この期間に作業か完成のあった受注はありません。"
              columns={[
                {
                  label: "受注番号",
                  value: (row) => (
                    <RelatedLink href={`/sales-orders/${row.id}`} allowed={permissions.has("salesOrders.view")}>
                      {row.number}
                    </RelatedLink>
                  ),
                },
                { label: "得意先", className: "max-w-40 truncate", value: (row) => row.customer.name },
                { label: "件名", className: "max-w-48 truncate", value: (row) => row.subject },
                { label: "受注金額", align: "right", value: (row) => yen(row.amount) },
                { label: "社内工数", align: "right", value: (row) => hours(row.minutes) },
                { label: "材料費", align: "right", value: (row) => yen(row.material) },
                { label: "社内加工費", align: "right", value: (row) => yen(internalCostOf(row)) },
                { label: "外注費", align: "right", value: (row) => yen(row.outsourcing) },
                { label: "原価", align: "right", value: (row) => yen(row.total) },
                {
                  label: "利益(率)",
                  align: "right",
                  value: (row) =>
                    row.profit ? (
                      <strong className={cn(row.profit.lt(0) && "text-destructive")}>
                        {yen(row.profit)}
                        <span className="ml-1.5 text-xs font-normal">
                          ({formatPercent(percentOf(row.profit, row.amount))})
                        </span>
                      </strong>
                    ) : (
                      <StatusBadge tone="info">製造中</StatusBadge>
                    ),
                },
              ]}
              footer={
                <TableRow>
                  <TableCell colSpan={3}>合計</TableCell>
                  {[
                    yen(totals.amount),
                    hours(totals.minutes),
                    yen(totals.material),
                    yen(totals.internal),
                    yen(totals.outsourcing),
                    yen(totals.total),
                    `${yen(totals.profit)}(${formatPercent(totals.rate)})`,
                  ].map((value, index) => (
                    <TableCell key={index} className="text-right tabular-nums">
                      {value}
                    </TableCell>
                  ))}
                </TableRow>
              }
            />
          </div>
        </>
      )}
      <div className="grid gap-4">
        {timeTable("products", products)}
        {timeTable("employees", employees)}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        時間の単位は「時間」です。製品別と担当者別は、期間内の作業だけを集計します。
        {showCost &&
          "受注別は、期間内に作業か完成のあった受注について、初めからの時間と原価を合計します。利益は、製造の終わった受注だけで求め、在庫から出荷する明細は含めません。"}
      </p>
    </>
  );
}
