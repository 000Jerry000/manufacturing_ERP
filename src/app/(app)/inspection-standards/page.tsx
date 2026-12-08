import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { StatusBadge } from "@/components/common/status-badge";
import { samplingText, standardTarget } from "@/features/inspection-standards/columns";
import { listStandards } from "@/features/inspection-standards/queries";
import { STANDARD_STATES, standardListSchema } from "@/features/inspection-standards/schema";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { filterOptionsOf, optionsOf } from "@/lib/fields";
import { businessToday, formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査基準" };

export default async function InspectionStandardsPage({ searchParams }: PageProps<"/inspection-standards">) {
  const { permissions } = await requirePermission("inspections.view");
  const params = standardListSchema.parse(await searchParams);
  const { total, rows } = await listStandards(params);

  return (
    <DataList
      title="検査基準"
      description="品目と検査の種類ごとに決めた、検査項目と合格の基準です。検査を登録すると、使用中の版の項目を使います。"
      path="/inspection-standards"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.item.code} ${row.item.name}`}
      rowClassName={(row) => (row.retiredAt ? "text-muted-foreground" : undefined)}
      create={permissions.has("inspections.edit") && { href: "/inspection-standards/new", label: "検査基準を登録" }}
      empty="条件に一致する検査基準はありません。"
      filters={[
        { type: "text", name: "q", label: "品目・検査項目" },
        { type: "select", name: "type", label: "検査の種類", options: filterOptionsOf(INSPECTION_TYPE_LABELS) },
        {
          type: "select",
          name: "state",
          label: "状態",
          options: [...optionsOf(STANDARD_STATES), { value: "ALL", label: "すべて" }],
        },
      ]}
      columns={[
        {
          label: "品目",
          sortKey: "code",
          value: (row) => (
            <PrimaryLink href={`/inspection-standards/${row.id}`}>
              {row.item.code} {row.item.name}
            </PrimaryLink>
          ),
        },
        { label: "検査", value: standardTarget },
        { label: "版", align: "right", value: (row) => `第${row.revision}版` },
        {
          label: "状態",
          value: (row) => (
            <StatusBadge tone={row.retiredAt ? "neutral" : "success"}>
              {STANDARD_STATES[row.retiredAt ? "RETIRED" : "CURRENT"]}
            </StatusBadge>
          ),
        },
        {
          label: "検査の方法",
          value: (row) => (
            <>
              {samplingText(row)}
              <span className="block text-xs text-muted-foreground">
                不良率{formatDecimal(row.allowedDefectRate)}%以下で合格
              </span>
            </>
          ),
        },
        {
          label: "検査項目",
          className: "max-w-64 truncate",
          value: (row) => `${row.items.length}件: ${row.items.map((item) => item.name).join("、")}`,
        },
        { label: "検査の数", align: "right", value: (row) => `${row._count.inspections}件` },
        {
          label: "登録日",
          sortKey: "createdAt",
          value: (row) => businessToday(row.createdAt).replaceAll("-", "/"),
        },
      ]}
    />
  );
}
