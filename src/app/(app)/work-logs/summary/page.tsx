import type { Metadata } from "next";
import { ColumnChart } from "@/components/common/charts";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { Input } from "@/components/ui/input";
import { TableCell, TableRow } from "@/components/ui/table";
import { listDepartments } from "@/features/departments/service";
import { canViewLaborCost } from "@/features/items/access";
import { numberFormatter, yen } from "@/features/reports/display";
import {
  SUMMARY_UNITS,
  WORK_GROUPS,
  type WorkGroup,
  addTotals,
  bucketTick,
  efficiencyOf,
  groupColumns,
  hoursOf,
  hoursText,
  periodColumn,
  productivityOf,
  rangeText,
  summaryRange,
  summarySchema,
  workByGroup,
  workByPeriod,
  workTotalColumns,
} from "@/features/work-logs/summary";
import { WorkLogNav } from "@/features/work-logs/work-log-nav";
import { type Column, isNumeric } from "@/lib/audit";
import { optionsOf, recordFilterOptions } from "@/lib/fields";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "作業時間の集計" };

const PATH = "/work-logs/summary";

/** 集計した対象の詳細を開く画面 */
const LINKS: Partial<Record<WorkGroup, { permission: "productionOrders.view" | "products.view"; path: string }>> = {
  PRODUCT: { permission: "products.view", path: "/products" },
  ORDER: { permission: "productionOrders.view", path: "/production-orders" },
};

/** 小数の桁は、合計の行も含めて列の中でそろえる */
const tableColumns = <Row,>(columns: readonly Column<Row>[], rows: Row[]) =>
  columns.map(([label, value, type]) => {
    const format = isNumeric(type) ? numberFormatter(rows.map(value)) : (text: string) => text || "–";
    return {
      label: label.replace(/\((時間|円)\)$/, ""),
      align: isNumeric(type) ? ("right" as const) : undefined,
      value: (row: Row) => format(value(row)),
    };
  });

export default async function WorkSummaryPage({ searchParams }: PageProps<"/work-logs/summary">) {
  const { permissions } = await requirePermission("workLogs.view");
  const params = summarySchema.parse(await searchParams);
  const { unit, group, department } = params;
  const range = summaryRange(params);
  const [periods, groups, departments] = await Promise.all([
    workByPeriod(unit, { ...range, department }),
    workByGroup(group, { ...range, department }),
    listDepartments(),
  ]);
  const showCost = canViewLaborCost(permissions);
  const total = addTotals(periods);
  const totalColumns = workTotalColumns<typeof total>(showCost);
  const numbersOf = (rows: (typeof total)[]) => tableColumns(totalColumns, [...rows, total]);
  const link = LINKS[group];
  const heads = groupColumns<(typeof groups)[number]>(group);
  const totalCells = (rows: (typeof total)[]) =>
    numbersOf(rows).map((column) => (
      <TableCell key={column.label} className="text-right tabular-nums">
        {column.value(total)}
      </TableCell>
    ));

  return (
    <>
      <PageHeader
        title="作業時間の集計"
        description={`${SUMMARY_UNITS[unit]}の作業時間を、標準時間と比べます。${rangeText(range)}`}
        trail={[{ label: "作業実績", href: "/work-logs" }]}
        actions={<ExportButtons path={`${PATH}/export`} params={{ ...params, table: "detail" }} />}
      />
      <WorkLogNav current={PATH} />
      <div className="mb-4 [&>form]:rounded-b-lg [&>form]:border-b">
        <FilterBar pathname={PATH} state={params} keep={[]} submitLabel="集計">
          <FilterField id="unit" label="区切り">
            <FilterSelect id="unit" name="unit" defaultValue={unit} options={optionsOf(SUMMARY_UNITS)} />
          </FilterField>
          <FilterField id="group" label="内訳">
            <FilterSelect id="group" name="group" defaultValue={group} options={optionsOf(WORK_GROUPS)} />
          </FilterField>
          <FilterField id="department" label="部署">
            <FilterSelect
              id="department"
              name="department"
              defaultValue={department}
              options={recordFilterOptions(departments)}
            />
          </FilterField>
          <FilterField id="from" label="作業日(から)">
            <Input id="from" name="from" type="date" defaultValue={params.from || range.from} />
          </FilterField>
          <FilterField id="to" label="作業日(まで)">
            <Input id="to" name="to" type="date" defaultValue={params.to || range.to} />
          </FilterField>
        </FilterBar>
      </div>
      <StatTiles
        stats={[
          { label: "作業時間", value: hoursText(total.minutes), note: `標準時間 ${hoursText(total.standard)}` },
          { label: "能率", value: efficiencyOf(total) ? `${efficiencyOf(total)}%` : "–", note: "標準時間 ÷ 作業時間" },
          { label: "時間外", value: hoursText(total.overtime), note: "所定の勤務時間の外に行った作業" },
          showCost
            ? { label: "労務費", value: yen(total.labor), note: "時間外の割増を含みます" }
            : { label: "良品/時間", value: productivityOf(total) || "–", note: "工程ごとの延べ数で計算します" },
        ]}
      />
      <div className="mb-4">
        <SectionCard title={`${SUMMARY_UNITS[unit]}の作業時間`}>
          <ColumnChart
            title={`${SUMMARY_UNITS[unit]}の作業時間`}
            unit="時間"
            stacked
            series={[
              { key: "regular", label: "所定の時間内" },
              { key: "overtime", label: "時間外" },
            ]}
            data={periods.map((row) => ({
              label: bucketTick(unit, row.bucket),
              regular: Number(hoursOf(row.minutes - row.overtime)),
              overtime: Number(hoursOf(row.overtime)),
            }))}
          />
        </SectionCard>
      </div>
      <div className="grid gap-4">
        <TableCard
          title={`${WORK_GROUPS[group]}ごとの作業時間`}
          aside={<ExportButtons size="sm" path={`${PATH}/export`} params={{ ...params, table: "group" }} />}
          rows={groups}
          rowKey={(row) => `${row.id}-${row.note}`}
          empty="この期間の作業実績はありません。"
          columns={[
            ...tableColumns(heads, groups).map((column, index) =>
              index === 0 && link && permissions.has(link.permission)
                ? {
                    ...column,
                    value: (row: (typeof groups)[number]) => (
                      <PrimaryLink href={`${link.path}/${row.id}`}>{column.value(row)}</PrimaryLink>
                    ),
                  }
                : column,
            ),
            ...numbersOf(groups),
          ]}
          footer={
            <TableRow>
              <TableCell colSpan={heads.length}>合計</TableCell>
              {totalCells(groups)}
            </TableRow>
          }
        />
        <TableCard
          title={`${SUMMARY_UNITS[unit]}の作業時間`}
          aside={<ExportButtons size="sm" path={`${PATH}/export`} params={{ ...params, table: "period" }} />}
          rows={periods}
          rowKey={(row) => row.bucket}
          empty="この期間の作業実績はありません。"
          rowClassName={(row) => (row.logs === 0 ? "text-muted-foreground" : undefined)}
          columns={[...tableColumns([periodColumn as Column<(typeof periods)[number]>], periods), ...numbersOf(periods)]}
          footer={
            <TableRow>
              <TableCell>合計</TableCell>
              {totalCells(periods)}
            </TableRow>
          }
        />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        時間の単位は「時間」です。画面の右上の出力は、{SUMMARY_UNITS[unit]}と{WORK_GROUPS[group]}ごとの両方で分けた明細です。標準時間は、出来高に応じた加工の時間と、段取りの標準時間です。手直しの標準時間は0、検査の標準時間は実績と同じとします。良品数と不良数は、通った工程の数だけ数えます。
      </p>
    </>
  );
}
