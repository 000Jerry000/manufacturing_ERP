import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { StatTiles } from "@/components/common/stat-tiles";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { getCompanySetting } from "@/features/settings/service";
import { evaluationStart, listSupplierPerformance } from "@/features/supplier-performance/queries";
import { RatingBadge } from "@/features/supplier-performance/rating-badge";
import {
  EVALUATION_MONTHS,
  SUPPLIER_RATINGS,
  supplierPerformanceListSchema,
} from "@/features/supplier-performance/schema";
import { SUPPLIER_CATEGORY_LABELS } from "@/features/suppliers/schema";
import { filterOptionsOf, optionsOf, statusFilterOptions } from "@/lib/fields";
import { formatDate, formatYen, fromIsoDate } from "@/lib/format";
import { formatPercent, percentOf, sum } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "仕入先の評価" };

export default async function SupplierPerformancePage({ searchParams }: PageProps<"/supplier-performance">) {
  const { permissions } = await requirePermission("purchaseOrders.view");
  const showPrice = canViewMaterialCost(permissions);
  const params = withPriceSort(supplierPerformanceListSchema.parse(await searchParams), showPrice, "code");
  const [rows, setting] = await Promise.all([listSupplierPerformance(params), getCompanySetting()]);
  const start = (params.page - 1) * params.size;
  const from = evaluationStart(params.months);
  const countOf = (key: "lines" | "onTime" | "overdue") => rows.reduce((total, row) => total + row[key], 0);
  const link = (id: string, name: string) =>
    permissions.has("suppliers.view") ? <PrimaryLink href={`/suppliers/${id}`}>{name}</PrimaryLink> : name;

  return (
    <DataList
      title="仕入先の評価"
      description={`${formatDate(fromIsoDate(from))}から今日までに入荷した明細で、納期と品質を評価します。`}
      path="/supplier-performance"
      params={params}
      total={rows.length}
      rows={rows.slice(start, start + params.size)}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.code} ${row.name}`}
      empty="条件に一致する仕入先はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "仕入先コード・名称・フリガナ" },
        { type: "select", name: "months", label: "期間", options: optionsOf(EVALUATION_MONTHS) },
        { type: "select", name: "category", label: "区分", options: filterOptionsOf(SUPPLIER_CATEGORY_LABELS) },
        { type: "select", name: "rating", label: "評価", options: statusFilterOptions(SUPPLIER_RATINGS) },
      ]}
      columns={[
        { label: "コード", sortKey: "code", value: (row) => row.code },
        { label: "仕入先", value: (row) => link(row.id, row.name) },
        { label: "評価", value: (row) => <RatingBadge rating={row.rating} /> },
        {
          label: "入荷した明細",
          sortKey: "lines",
          align: "right",
          value: (row) => (
            <PrimaryLink href={`/purchase-history?supplier=${row.id}&kind=RECEIPT&from=${from}`}>
              {row.lines}件
            </PrimaryLink>
          ),
        },
        {
          label: "納期遵守率",
          sortKey: "onTimeRate",
          align: "right",
          value: (row) => (
            <>
              {formatPercent(row.onTimeRate)}
              {row.lateDays && (
                <span className="block text-xs text-muted-foreground">
                  遅れ {row.lines - row.onTime}件・平均{row.lateDays.toString()}日
                </span>
              )}
            </>
          ),
        },
        {
          label: "発注から入荷まで",
          sortKey: "averageDays",
          align: "right",
          value: (row) => (row.averageDays ? `${row.averageDays}日` : "–"),
        },
        {
          label: "不良率",
          sortKey: "defectRate",
          align: "right",
          value: (row) => (
            <>
              {formatPercent(row.defectRate)}
              {row.defectLines > 0 && (
                <span className="block text-xs text-muted-foreground">不良のあった明細 {row.defectLines}件</span>
              )}
            </>
          ),
        },
        {
          label: "納期を過ぎた発注残",
          align: "right",
          value: (row) => (
            <span className={row.overdue > 0 ? "font-bold text-destructive" : undefined}>{row.overdue}件</span>
          ),
        },
        showPrice && {
          label: "仕入高(税抜)",
          sortKey: "amount",
          align: "right",
          value: (row) => formatYen(row.amount),
        },
      ]}
    >
      <StatTiles
        stats={[
          {
            label: "納期遵守率",
            value: formatPercent(percentOf(countOf("onTime"), countOf("lines"))),
            note: `目標 ${setting.supplierOnTimeTarget}%以上`,
          },
          {
            label: "不良率",
            value: formatPercent(
              percentOf(sum(rows.map((row) => row.defective)), sum(rows.map((row) => row.delivered))),
            ),
            note: `上限 ${setting.supplierDefectLimit}%`,
          },
          {
            label: "評価の内訳",
            value: (Object.keys(SUPPLIER_RATINGS) as (keyof typeof SUPPLIER_RATINGS)[])
              .map((rating) => `${rating} ${rows.filter((row) => row.rating === rating).length}`)
              .join(" / "),
            note: "納期と品質の目標を、A は両方、B は片方だけ達成",
          },
          {
            label: "納期を過ぎた発注残",
            value: `${countOf("overdue")}件`,
            href: "/purchase-orders?status=LATE",
            alert: countOf("overdue") > 0,
          },
        ]}
      />
    </DataList>
  );
}
