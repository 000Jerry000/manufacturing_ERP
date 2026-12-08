import { Download } from "lucide-react";
import { forbidden } from "next/navigation";
import type { ReactNode } from "react";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { FilterBar } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { SubNav } from "@/components/common/sub-nav";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import { ANALYSES, type AnalysisKey, type ReportTableDefinition, totalCells } from "@/features/reports/definition";
import { numberFormatter } from "@/features/reports/display";
import {
  type MonthRange,
  type Period,
  monthOptions,
  periodOptions,
  periodParams,
  periodQuery,
  rangeLabel,
  rangeOf,
} from "@/features/reports/period";
import { PeriodFields } from "@/features/reports/period-fields";
import { REPORT_TABLES, type ReportTableKey } from "@/features/reports/tables";
import { getCompanySetting } from "@/features/settings/service";
import { isNumeric } from "@/lib/audit";
import { formatCount } from "@/lib/format";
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
    <div className="mb-5 [&>form]:rounded-b-lg [&>form]:border-b">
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

type ReportPageProps = {
  analysis: AnalysisKey;
  context: ReportContext;
  /** 省略すると「○○の分析」 */
  title?: string;
  description: string;
  /** 現在の残高だけを見る画面では、期間を選ばない */
  hasPeriod?: boolean;
  children: ReactNode;
};

export function AnalysisPage({ analysis, context, title, description, hasPeriod = true, children }: ReportPageProps) {
  const { label, href } = ANALYSES[analysis];
  return (
    <>
      <PageHeader title={title ?? `${label}の分析`} description={description} trail={[{ label: "経営分析" }]} />
      <SubNav
        label="分析の切り替え"
        current={href}
        items={Object.values(ANALYSES).map((item) => item.allowed(context.permissions) && item)}
      />
      {hasPeriod && <PeriodFilter pathname={href} context={context} />}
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
  const exportHref = `/reports/export?table=${table}&${periodQuery(context)}`;
  return (
    <TableCard
      className={className}
      title={definition.title}
      aside={
        <span className="flex gap-1">
          <ExportLink href={exportHref} label="CSV" title={definition.title} />
          <ExportLink href={`${exportHref}&format=xlsx`} label="Excel" title={definition.title} />
          <ExportLink href={`${exportHref}&format=pdf`} label="PDF" title={definition.title} />
        </span>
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

function ExportLink({ href, label, title }: { href: string; label: string; title: string }) {
  return (
    <Button variant="ghost" size="sm" asChild>
      <a
        href={href}
        aria-label={`${title}を${label}で出力`}
        {...(label === "PDF" ? { target: "_blank", rel: "noopener" } : { download: true })}
      >
        <Download />
        {label}
      </a>
    </Button>
  );
}
