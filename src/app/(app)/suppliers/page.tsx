import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { bulkActivation } from "@/components/common/bulk-actions";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { resumeSuppliersAction, stopSuppliersAction } from "@/features/suppliers/actions";
import { listSuppliers } from "@/features/suppliers/queries";
import { SUPPLIER_CATEGORY_LABELS, supplierListSchema } from "@/features/suppliers/schema";
import { filterOptionsOf } from "@/lib/fields";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "仕入先" };

export default async function SuppliersPage({ searchParams }: PageProps<"/suppliers">) {
  const { permissions } = await requirePermission("suppliers.view");
  const params = supplierListSchema.parse(await searchParams);
  const { total, rows } = await listSuppliers(params);

  return (
    <DataList
      title="仕入先"
      description="材料・部品の仕入先と外注加工先、その取引条件を管理します。"
      path="/suppliers"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.code} ${row.name}`}
      bulkActions={bulkActivation(permissions.has("suppliers.edit"), {
        stop: stopSuppliersAction,
        resume: resumeSuppliersAction,
      })}
      create={permissions.has("suppliers.edit") && { href: "/suppliers/new", label: "仕入先を登録" }}
      empty="条件に一致する仕入先はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "コード・名称・フリガナ・担当者・電話番号" },
        {
          type: "select",
          name: "category",
          label: "区分",
          options: filterOptionsOf(SUPPLIER_CATEGORY_LABELS),
        },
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
          label: "仕入先名",
          sortKey: "nameKana",
          value: (row) => <PrimaryLink href={`/suppliers/${row.id}`}>{row.name}</PrimaryLink>,
        },
        {
          label: "状態",
          value: (row) => (
            <ActiveBadge isActive={row.isActive} activeLabel="取引中" inactiveLabel="取引停止" />
          ),
        },
        { label: "区分", value: (row) => SUPPLIER_CATEGORY_LABELS[row.category] },
        { label: "電話番号", value: (row) => row.phone },
        { label: "先方担当者", value: (row) => row.contactName || "–" },
        { label: "支払条件", value: formatPaymentTerms },
      ]}
    />
  );
}
