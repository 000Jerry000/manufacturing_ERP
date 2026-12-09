import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { ListTotals } from "@/components/common/list-totals";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { limitsText } from "@/features/inspection-standards/columns";
import { measurementTarget } from "@/features/inspections/columns";
import { InspectionNav } from "@/features/inspections/inspection-nav";
import { listMeasurements } from "@/features/inspections/queries";
import { INSPECTION_TYPE_LABELS, JUDGEMENT_LABELS, measurementListSchema } from "@/features/inspections/schema";
import { filterOptionsOf } from "@/lib/fields";
import { formatCount, formatDate } from "@/lib/format";
import { formatPercent, percentOf } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "測定の記録" };

export default async function MeasurementHistoryPage({ searchParams }: PageProps<"/inspections/history">) {
  await requirePermission("inspections.view");
  const params = measurementListSchema.parse(await searchParams);
  const { total, failed, rows } = await listMeasurements(params);

  return (
    <DataList
      title="測定の記録"
      description="これまでの検査の結果を、検査項目ごとに探せます。取り消した検査は含みません。"
      trail={[{ label: "品質検査", href: "/inspections" }]}
      path="/inspections/history"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.inspection.number} ${row.name}`}
      empty="条件に一致する記録はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "検査番号・品目・製造番号" },
        { type: "text", name: "name", label: "検査項目" },
        { type: "select", name: "type", label: "種類", options: filterOptionsOf(INSPECTION_TYPE_LABELS) },
        { type: "select", name: "judgement", label: "判定", options: filterOptionsOf(JUDGEMENT_LABELS) },
        { type: "date", name: "from", label: "検査日(から)" },
        { type: "date", name: "to", label: "検査日(まで)" },
      ]}
      columns={[
        { label: "検査日", sortKey: "inspectionDate", value: (row) => formatDate(row.inspection.inspectionDate) },
        {
          label: "検査番号",
          sortKey: "number",
          value: ({ inspection }) => (
            <>
              <PrimaryLink href={`/inspections/${inspection.id}`}>{inspection.number}</PrimaryLink>
              <span className="block text-xs text-muted-foreground">{INSPECTION_TYPE_LABELS[inspection.type]}</span>
            </>
          ),
        },
        {
          label: "品目",
          sortKey: "item",
          className: "max-w-56 truncate",
          value: ({ inspection: { item } }) => `${item.code} ${item.name}`,
        },
        { label: "対象", className: "max-w-36 truncate", value: measurementTarget },
        { label: "検査項目", sortKey: "name", className: "font-medium", value: (row) => row.name },
        {
          label: "規格・合格の基準",
          className: "max-w-48 truncate",
          value: (row) => [limitsText(row), row.criteria].filter(Boolean).join(" / ") || "–",
        },
        {
          label: "測定値",
          align: "right",
          value: (row) => (row.measuredValue ? <Quantity value={row.measuredValue} unit={row.unit} /> : "–"),
        },
        {
          label: "判定",
          value: (row) => (
            <StatusBadge tone={row.isPassed ? "success" : "danger"}>{row.isPassed ? "合格" : "不合格"}</StatusBadge>
          ),
        },
        { label: "検査した人", value: (row) => row.inspection.inspector.name },
      ]}
      summary={
        <ListTotals
          items={[
            ["測定", `${formatCount(total)}件`],
            ["不合格", `${formatCount(failed)}件(${formatPercent(percentOf(failed, total))})`],
          ]}
        />
      }
    >
      <InspectionNav current="/inspections/history" />
    </DataList>
  );
}
