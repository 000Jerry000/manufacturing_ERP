import { forbidden } from "next/navigation";
import type { ReactNode } from "react";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { SubNav } from "@/components/common/sub-nav";
import { TableCell, TableRow } from "@/components/ui/table";
import { ANALYSES, type AnalysisKey, type ReportTableDefinition, totalCells } from "@/features/reports/definition";
import { numberFormatter } from "@/features/reports/display";
import {
  type MonthRange,
  type Period,
  asOfDate,
  asOfOptions,
  monthOptions,
  periodOptions,
  periodParams,
  periodCondition,
  rangeLabel,
  rangeOf,
} from "@/features/reports/period";
import { PeriodFields } from "@/features/reports/period-fields";
import { REPORT_TABLES, type ReportTableKey } from "@/features/reports/tables";
import { getCompanySetting } from "@/features/settings/service";
import { isNumeric } from "@/lib/audit";
import { formatCount, formatDate, fromIsoDate } from "@/lib/format";
import type { RawSearchParams } from "@/lib/list-params";
import type { Permission } from "@/lib/permissions";
import { requireUser } from "@/server/auth/session";

export type ReportContext = { permissions: ReadonlySet<Permission>; period: Period; range: MonthRange };

/** 権限を確認し、集計する期間を決める。どの分析画面も、最初にこれを呼ぶ */
export async function loadAnalysisContext(analysis: AnalysisKey, searchParams: RawSearchParams): Promise<ReportContext> {
  const { permissions } = await requireUser();
  if (!ANALYSES[analysis].allowed(permissions)) forbidden();
  return { permissions, ...(await loadPeriod(searchParams)) };
}

/** URL で指定した期間 */
export async function loadPeriod(searchParams: RawSearchParams): Promise<Omit<ReportContext, "permissions">> {
  const params = periodParams.parse(searchParams);
  const { fiscalYearStartMonth } = await getCompanySetting();
  return { period: params.period, range: rangeOf(params, fiscalYearStartMonth) };
}

/** 集計する期間の選択。pathname は、この欄を置く画面 */
export async function PeriodFilter({ pathname, context }: { pathname: string; context: ReportContext }) {
  const { fiscalYearStartMonth } = await getCompanySetting();
  return (
    <div className="mb-4 [&>form]:rounded-b-lg [&>form]:border-b">
      <FilterBar pathname={pathname} state={{ period: context.period, ...context.range }} keep={[]} submitLabel="表示">
        <PeriodFields
          period={context.period}
          range={context.range}
          periods={periodOptions(fiscalYearStartMonth)}
          months={monthOptions()}
        />
        <p className="self-end py-2 text-sm text-muted-foreground tabular-nums">{rangeLabel(context.range)}</p>
      </FilterBar>
    </div>
  );
}

/** 残高を見る基準の月の選択。今月なら今日、過去の月なら月末の残高になる */
export function AsOfFilter({ pathname, context }: { pathname: string; context: ReportContext }) {
  const { to } = context.range;
  return (
    <div className="mb-4 [&>form]:rounded-b-lg [&>form]:border-b">
      <FilterBar pathname={pathname} state={{ period: "CUSTOM", from: to, to }} keep={["period"]} submitLabel="表示">
        <FilterField id="to" label="基準の月">
          <FilterSelect id="to" name="to" defaultValue={to} options={asOfOptions()} />
        </FilterField>
        <p className="self-end py-2 text-sm text-muted-foreground tabular-nums">{asOfText(context.range)}</p>
      </FilterBar>
    </div>
  );
}

export const asOfText = (range: MonthRange) => `${formatDate(fromIsoDate(asOfDate(range)))}現在`;

type ReportPageProps = {
  analysis: AnalysisKey;
  context: ReportContext;
  /** 省略すると「○○の分析」 */
  title?: string;
  description: string;
  /** 現在の残高だけを見る画面では、期間を選ばない */
  hasPeriod?: boolean;
  /** 期間の代わりに、残高を見る基準の月を選ぶ */
  asOf?: boolean;
  children: ReactNode;
};

export function AnalysisPage({ analysis, context, title, description, hasPeriod = true, asOf = false, children }: ReportPageProps) {
  const { label, href } = ANALYSES[analysis];
  return (
    <>
      <PageHeader title={title ?? `${label}の分析`} description={description} />
      <SubNav
        label="分析の切り替え"
        current={href}
        items={Object.values(ANALYSES).map((item) => item.allowed(context.permissions) && item)}
      />
      {asOf ? (
        <AsOfFilter pathname={href} context={context} />
      ) : (
        hasPeriod && <PeriodFilter pathname={href} context={context} />
      )}
      {children}
    </>
  );
}

type ReportTableProps<Row> = {
  table: ReportTableKey;
  rows: Row[];
  context: ReportContext;
  className?: string;
};

/** 定義(REPORT_TABLES)から作る表。CSV、Excel、PDF も同じ定義で出力する */
export function ReportTable<Row>({ table, rows, context, className }: ReportTableProps<Row>) {
  const definition = REPORT_TABLES[table] as unknown as ReportTableDefinition<Row>;
  const { link, screen = {} } = definition;
  const shown = rows.slice(0, screen.limit);
  const allColumns = definition.columns(context.permissions);
  const total = totalCells(definition, allColumns, rows);
  const firstShown = allColumns.findIndex(([label]) => !screen.hidden?.includes(label));
  const columns = allColumns.flatMap(([label, value, type], index) => {
    if (screen.hidden?.includes(label)) return [];
    // 「合計」と書いた列を画面で省略したときは、左端の列に書く
    const totalText = total?.[index] || (total && index === firstShown ? "合計" : "");
    const format = isNumeric(type) ? numberFormatter([...shown.map(value), totalText]) : (text: string) => text || "–";
    return [
      { label, isNumber: isNumeric(type), display: (row: Row) => format(value(row)), total: totalText && format(totalText) },
    ];
  });
  const omitted = [
    shown.length < rows.length && `${formatCount(rows.length)}件のうち${formatCount(shown.length)}件を表示しています。`,
    screen.hidden && "画面に表示していない項目も、出力した表で確認できます。",
  ].filter(Boolean);
  return (
    <TableCard
      className={className}
      title={definition.scope === "AS_OF" ? `${definition.title}(${asOfText(context.range)})` : definition.title}
      aside={
        <ExportButtons
          size="sm"
          label={definition.title}
          path="/reports/export"
          params={{ table, ...periodCondition(context) }}
        />
      }
      rows={shown}
      rowKey={definition.rowKey}
      empty={definition.scope === "NOW" ? "対象のデータはありません。" : "この期間のデータはありません。"}
      columns={columns.map(({ label, isNumber, display }) => ({
        label,
        align: isNumber ? ("right" as const) : undefined,
        value: (row: Row) => {
          const href = link?.label === label ? link.href(row) : null;
          return href ? (
            <RelatedLink href={href} allowed={context.permissions.has(link!.permission)}>
              {display(row)}
            </RelatedLink>
          ) : (
            display(row)
          );
        },
      }))}
      footer={(total || omitted.length > 0) && (
        <>
          {total && (
            <TableRow>
              {columns.map(({ label, isNumber, total: text }) => (
                <TableCell key={label} className={isNumber ? "text-right tabular-nums" : undefined}>
                  {text}
                </TableCell>
              ))}
            </TableRow>
          )}
          {omitted.length > 0 && (
            <TableRow>
              <TableCell colSpan={columns.length} className="text-xs font-normal text-muted-foreground">
                {omitted}
              </TableCell>
            </TableRow>
          )}
        </>
      )}
    />
  );
}
