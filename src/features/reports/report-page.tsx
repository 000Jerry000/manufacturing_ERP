import { Download } from "lucide-react";
import { forbidden } from "next/navigation";
import type { ReactNode } from "react";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { SubNav } from "@/components/common/sub-nav";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import { REPORTS, type ReportKey, type ReportTableDefinition } from "@/features/reports/definition";
import { numberFormatter } from "@/features/reports/display";
import { type MonthRange, type Period, periodOptions, periodParams, rangeLabel, rangeOf } from "@/features/reports/period";
import { REPORT_TABLES, type ReportTableKey } from "@/features/reports/tables";
import { getCompanySetting } from "@/features/settings/service";
import { formatCount } from "@/lib/format";
import type { RawSearchParams } from "@/lib/list-params";
import type { Permission } from "@/lib/permissions";
import { requirePermission } from "@/server/auth/session";

export type ReportContext = { permissions: ReadonlySet<Permission>; period: Period; range: MonthRange };

/** 権限を確認し、集計する期間を決める。どの分析画面も、最初にこれを呼ぶ */
export async function loadReportContext(
  report: ReportKey,
  searchParams: RawSearchParams,
  permission: Permission = "reports.view",
): Promise<ReportContext> {
  const { permissions } = await requirePermission(permission);
  if (!REPORTS[report].allowed(permissions)) forbidden();
  const { period } = periodParams.parse(searchParams);
  const { fiscalYearStartMonth } = await getCompanySetting();
  return { permissions, period, range: rangeOf(period, fiscalYearStartMonth) };
}

/** 集計する期間の選択。pathname は、この欄を置く画面 */
export async function PeriodFilter({ pathname, context }: { pathname: string; context: ReportContext }) {
  const { fiscalYearStartMonth } = await getCompanySetting();
  return (
    <div className="mb-5 [&>form]:rounded-b-lg [&>form]:border-b">
      <FilterBar pathname={pathname} state={{ period: context.period }} keep={[]} submitLabel="表示">
        <FilterField id="period" label="集計する期間">
          <FilterSelect
            id="period"
            name="period"
            defaultValue={context.period}
            options={periodOptions(fiscalYearStartMonth)}
          />
        </FilterField>
        <p className="self-end py-2 text-sm text-muted-foreground tabular-nums">{rangeLabel(context.range)}</p>
      </FilterBar>
    </div>
  );
}

type ReportPageProps = {
  report: ReportKey;
  context: ReportContext;
  /** 省略すると「○○の分析」 */
  title?: string;
  description: string;
  /** 現在の残高だけを見る画面では、期間を選ばない */
  hasPeriod?: boolean;
  children: ReactNode;
};

export function ReportPage({ report, context, title, description, hasPeriod = true, children }: ReportPageProps) {
  const { label, href } = REPORTS[report];
  return (
    <>
      <PageHeader title={title ?? `${label}の分析`} description={description} trail={[{ label: "経営分析" }]} />
      <SubNav
        label="分析の切り替え"
        current={href}
        items={Object.values(REPORTS).map((item) => item.allowed(context.permissions) && item)}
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

/** 定義(REPORT_TABLES)から作る表。CSV と Excel も同じ定義で出力する */
export function ReportTable<Row>({ table, rows, context, className }: ReportTableProps<Row>) {
  const definition = REPORT_TABLES[table] as unknown as ReportTableDefinition<Row>;
  const { link, screen = {} } = definition;
  const total = definition.total?.(rows);
  const shown = rows.slice(0, screen.limit);
  const columns = definition
    .columns(context.permissions)
    .filter(([label]) => !screen.hidden?.includes(label))
    .map(([label, value, type]) => {
      const format = type === "number" ? numberFormatter([...shown, ...(total ? [total] : [])].map(value)) : null;
      return { label, value, isNumber: format !== null, display: (row: Row) => (format ? format(value(row)) : value(row) || "–") };
    });
  const omitted = [
    shown.length < rows.length && `${formatCount(rows.length)}件のうち${formatCount(shown.length)}件を表示しています。`,
    screen.hidden && `${screen.hidden.map((label) => label.replace(/\(.*\)$/, "")).join("、")}は、出力した表で確認できます。`,
  ].filter(Boolean);
  const exportHref = `/reports/export?table=${table}&period=${context.period}`;
  return (
    <TableCard
      className={className}
      title={definition.title}
      aside={
        <span className="flex gap-1">
          <ExportLink href={exportHref} label="CSV" title={definition.title} />
          <ExportLink href={`${exportHref}&format=xlsx`} label="Excel" title={definition.title} />
        </span>
      }
      rows={shown}
      rowKey={definition.rowKey}
      empty="この期間のデータはありません。"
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
              {columns.map(({ label, value, isNumber, display }) => (
                <TableCell key={label} className={isNumber ? "text-right tabular-nums" : undefined}>
                  {value(total) && display(total)}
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
      <a href={href} download aria-label={`${title}を${label}で出力`}>
        <Download />
        {label}
      </a>
    </Button>
  );
}
