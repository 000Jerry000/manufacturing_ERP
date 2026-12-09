import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Quantity } from "@/components/common/quantity";
import { inspectionTarget, passedQuantity } from "@/features/inspections/columns";
import { InspectionNav } from "@/features/inspections/inspection-nav";
import { InspectionResultBadge, InspectionStatusBadge } from "@/features/inspections/inspection-status";
import { listInspections } from "@/features/inspections/queries";
import {
  INSPECTION_RESULT,
  INSPECTION_STATUS,
  INSPECTION_TYPE_LABELS,
  inspectionListSchema,
} from "@/features/inspections/schema";
import { filterOptionsOf, statusFilterOptions } from "@/lib/fields";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "品質検査" };

export default async function InspectionsPage({ searchParams }: PageProps<"/inspections">) {
  const { permissions } = await requirePermission("inspections.view");
  const params = inspectionListSchema.parse(await searchParams);
  const { total, rows } = await listInspections(params);

  return (
    <DataList
      title="品質検査"
      description="受入検査、工程内検査、最終検査の結果です。最終検査を承認すると、完成品を入庫します。"
      path="/inspections"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      create={permissions.has("inspections.edit") && { href: "/inspections/waiting", label: "検査を登録" }}
      empty="条件に一致する検査はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "検査番号・品目・製造番号・入荷番号" },
        { type: "select", name: "type", label: "種類", options: filterOptionsOf(INSPECTION_TYPE_LABELS) },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(INSPECTION_STATUS) },
        {
          type: "select",
          name: "result",
          label: "判定",
          options: statusFilterOptions(INSPECTION_RESULT),
        },
        { type: "date", name: "from", label: "検査日(から)" },
        { type: "date", name: "to", label: "検査日(まで)" },
      ]}
      columns={[
        {
          label: "検査番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/inspections/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <InspectionStatusBadge status={row.status} /> },
        { label: "検査日", sortKey: "inspectionDate", value: (row) => formatDate(row.inspectionDate) },
        { label: "種類", value: (row) => INSPECTION_TYPE_LABELS[row.type] },
        { label: "品名", className: "max-w-52 truncate", value: (row) => `${row.item.code} ${row.item.name}` },
        { label: "対象", className: "max-w-52 truncate", value: inspectionTarget },
        { label: "検査数", align: "right", value: (row) => <Quantity value={row.quantity} unit={row.item.unit} /> },
        { label: "合格", align: "right", value: (row) => <Quantity value={passedQuantity(row)} unit={row.item.unit} /> },
        {
          label: "不合格",
          align: "right",
          value: (row) => (
            <Quantity
              value={row.defectQuantity}
              unit={row.item.unit}
              className={row.defectQuantity.gt(0) ? "font-bold text-destructive" : undefined}
            />
          ),
        },
        { label: "判定", value: (row) => <InspectionResultBadge result={row.result} /> },
        { label: "検査した人", value: (row) => row.inspector.name },
      ]}
    >
      <InspectionNav current="/inspections" />
    </DataList>
  );
}
