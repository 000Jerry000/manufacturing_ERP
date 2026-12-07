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
import { type MonthRange, type Period, periodOptions, periodParams, rangeLabel, rangeOf } from "@/features/reports/period";
import { REPORTS, REPORT_TABLES, type ReportKey, type ReportTableDefinition, type ReportTableKey } from "@/features/reports/tables";
import { getCompanySetting } from "@/features/settings/service";
import { formatDecimal } from "@/lib/format";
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
  description: string;
  /** 現在の残高だけを見る画面では、期間を選ばない */
  hasPeriod?: boolean;
  children: ReactNode;
};

export function ReportPage({ report, context, description, hasPeriod = true, children }: ReportPageProps) {
  const { label, href } = REPORTS[report];
  return (
    <>
      <PageHeader title={`${label}の分析`} description={description} trail={[{ label: "経営分析" }]} />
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
  const { link } = definition;
  const columns = definition.columns(context.permissions);
  const display = (row: Row, [, value, type]: (typeof columns)[number]) => {
    const text = value(row);
    return type === "number" && text ? formatDecimal(text) : text || "–";
  };
  const total = definition.total?.(rows);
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
      rows={rows}
      rowKey={definition.rowKey}
      empty="この期間のデータはありません。"
      columns={columns.map((column) => ({
        label: column[0],
        align: column[2] === "number" ? ("right" as const) : undefined,
        value: (row: Row) => {
          const href = link?.label === column[0] ? link.href(row) : null;
          return href ? (
            <RelatedLink href={href} allowed={context.permissions.has(link!.permission)}>
              {display(row, column)}
            </RelatedLink>
          ) : (
            display(row, column)
          );
        },
      }))}
      footer={
        total && (
          <TableRow>
            {columns.map((column) => (
              <TableCell key={column[0]} className={column[2] === "number" ? "text-right tabular-nums" : undefined}>
                {column[1](total) && display(total, column)}
              </TableCell>
            ))}
          </TableRow>
        )
      }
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
