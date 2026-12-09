import type { Metadata } from "next";
import { bulkApproval } from "@/components/common/bulk-actions";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { approveQuotationsAction } from "@/features/quotations/actions";
import { listQuotations } from "@/features/quotations/queries";
import { QuotationStatusBadge } from "@/features/quotations/quotation-status";
import { QUOTATION_DISPLAY_STATUS, QUOTATION_FILTERS, quotationListSchema } from "@/features/quotations/schema";
import { statusFilterOptions } from "@/lib/fields";
import { formatDate, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "見積" };

export default async function QuotationsPage({ searchParams }: PageProps<"/quotations">) {
  const user = await requirePermission("quotations.view");
  const { permissions } = user;
  const params = quotationListSchema.parse(await searchParams);
  const { total, rows } = await listQuotations(params);

  return (
    <DataList
      title="見積"
      description="引合から見積の作成、承認、得意先への提出までを管理します。"
      path="/quotations"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.number} ${row.customer.name}`}
      bulkActions={[
        bulkApproval(user, "quotations.approve", {
          action: approveQuotationsAction,
          description: "承認した見積は、得意先へ提出できるようになります。申請した人に通知します。",
        }),
      ]}
      create={permissions.has("quotations.edit") && { href: "/quotations/new", label: "見積を作成" }}
      empty="条件に一致する見積はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "見積番号・件名・得意先" },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: statusFilterOptions(QUOTATION_DISPLAY_STATUS, QUOTATION_FILTERS),
        },
        { type: "date", name: "from", label: "見積日(から)" },
        { type: "date", name: "to", label: "見積日(まで)" },
      ]}
      columns={[
        {
          label: "見積番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/quotations/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <QuotationStatusBadge quotation={row} /> },
        { label: "見積日", sortKey: "issueDate", value: (row) => formatDate(row.issueDate) },
        { label: "得意先", value: (row) => row.customer.name },
        { label: "件名", value: (row) => row.subject, className: "max-w-72 truncate" },
        { label: "金額(税抜)", sortKey: "subtotal", align: "right", value: (row) => formatYen(row.subtotal) },
        { label: "有効期限", sortKey: "validUntil", value: (row) => formatDate(row.validUntil) },
        { label: "営業担当", value: (row) => row.salesRep?.name ?? "–" },
      ]}
    />
  );
}
