import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { bulkActivation } from "@/components/common/bulk-actions";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { resumeCustomersAction, stopCustomersAction } from "@/features/customers/actions";
import { listCustomers } from "@/features/customers/queries";
import { customerListSchema } from "@/features/customers/schema";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "得意先" };

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const { permissions } = await requirePermission("customers.view");
  const params = customerListSchema.parse(await searchParams);
  const { total, rows } = await listCustomers(params);

  return (
    <DataList
      title="得意先"
      description="見積・受注・請求で使う得意先と、その取引条件を管理します。"
      path="/customers"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.code} ${row.name}`}
      bulkActions={bulkActivation(permissions.has("customers.edit"), {
        stop: stopCustomersAction,
        resume: resumeCustomersAction,
      })}
      create={permissions.has("customers.edit") && { href: "/customers/new", label: "得意先を登録" }}
      empty="条件に一致する得意先はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "コード・名称・フリガナ・担当者・電話番号" },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: [
            { value: "active", label: "取引中" },
            { value: "inactive", label: "取引停止" },
            { value: "all", label: "すべて" },
          ],
        },
      ]}
      columns={[
        { label: "コード", sortKey: "code", value: (row) => row.code },
        {
          label: "得意先名",
          sortKey: "nameKana",
          value: (row) => <PrimaryLink href={`/customers/${row.id}`}>{row.name}</PrimaryLink>,
        },
        {
          label: "状態",
          value: (row) => (
            <ActiveBadge isActive={row.isActive} activeLabel="取引中" inactiveLabel="取引停止" />
          ),
        },
        { label: "電話番号", value: (row) => row.phone },
        { label: "先方担当者", value: (row) => row.contactName || "–" },
        { label: "営業担当", value: (row) => row.salesRep?.name ?? "–" },
        { label: "支払条件", value: formatPaymentTerms },
      ]}
    />
  );
}
