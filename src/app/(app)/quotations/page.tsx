import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { StatusBadge } from "@/components/common/status-badge";
import { listQuotations } from "@/features/quotations/queries";
import { QuotationStatusBadge } from "@/features/quotations/quotation-status";
import { QUOTATION_STATUS, quotationListSchema } from "@/features/quotations/schema";
import { statusFilterOptions } from "@/lib/fields";
import { businessToday, formatDate, formatYen, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "見積" };

export default async function QuotationsPage({ searchParams }: PageProps<"/quotations">) {
  const { permissions } = await requirePermission("quotations.view");
  const params = quotationListSchema.parse(await searchParams);
  const { total, rows } = await listQuotations(params);
  const today = businessToday();

  return (
    <DataList
      title="見積"
      description="引合から見積の作成、承認、得意先への提出までを管理します。"
      trail={[{ label: "販売管理" }]}
      path="/quotations"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      create={permissions.has("quotations.edit") && { href: "/quotations/new", label: "見積を作成" }}
      empty="条件に一致する見積はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "見積番号・件名・得意先" },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(QUOTATION_STATUS) },
        { type: "date", name: "from", label: "見積日(から)" },
        { type: "date", name: "to", label: "見積日(まで)" },
      ]}
      columns={[
        {
          label: "見積番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/quotations/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "見積日", sortKey: "issueDate", value: (row) => formatDate(row.issueDate) },
        { label: "得意先", value: (row) => row.customer.name },
        { label: "件名", value: (row) => row.subject, className: "max-w-72 truncate" },
        { label: "金額(税抜)", sortKey: "subtotal", align: "right", value: (row) => formatYen(row.subtotal) },
        {
          label: "有効期限",
          sortKey: "validUntil",
          value: (row) => (
            <span className="inline-flex items-center gap-2">
              {formatDate(row.validUntil)}
              {["APPROVED", "SUBMITTED"].includes(row.status) && toIsoDate(row.validUntil) < today && (
                <StatusBadge tone="danger">期限切れ</StatusBadge>
              )}
            </span>
          ),
        },
        { label: "営業担当", value: (row) => row.salesRep?.name ?? "–" },
        { label: "状態", value: (row) => <QuotationStatusBadge status={row.status} /> },
      ]}
    />
  );
}
