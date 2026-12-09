import type { Metadata } from "next";
import { bulkApproval } from "@/components/common/bulk-actions";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { listDepartments } from "@/features/departments/service";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { approvePurchaseRequestsAction } from "@/features/purchase-requests/actions";
import { listPurchaseRequests, requestProgress } from "@/features/purchase-requests/queries";
import { RequestNav } from "@/features/purchase-requests/request-nav";
import { RequestProgressBadge } from "@/features/purchase-requests/request-progress-badge";
import { PURCHASE_REQUEST_SOURCE_LABELS, purchaseRequestListSchema } from "@/features/purchase-requests/schema";
import { filterOptionsOf, recordFilterOptions } from "@/lib/fields";
import { formatDate, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "購買依頼" };

const STATUS_FILTERS = {
  DRAFT: "作成中",
  PENDING: "承認待ち",
  WAITING: "発注待ち・一部発注",
  ORDERED: "発注済",
  CLOSED: "打ち切り",
  CANCELLED: "取消",
};

export default async function PurchaseRequestsPage({ searchParams }: PageProps<"/purchase-requests">) {
  const user = await requirePermission("purchaseRequests.view");
  const { permissions } = user;
  const showPrice = canViewMaterialCost(permissions);
  const params = withPriceSort(purchaseRequestListSchema.parse(await searchParams), showPrice, "number");
  const [{ total, rows }, departments] = await Promise.all([listPurchaseRequests(params), listDepartments()]);

  return (
    <DataList
      title="購買依頼"
      description="材料や消耗品の購入を依頼します。承認されると、購買の担当者が発注します。"
      path="/purchase-requests"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.number} ${row.purpose}`}
      bulkActions={[
        bulkApproval(user, "purchaseRequests.approve", {
          action: approvePurchaseRequestsAction,
          description: "承認した依頼は、発注できるようになります。申請した人と購買の担当者に通知します。",
        }),
      ]}
      create={
        permissions.has("purchaseRequests.edit") && { href: "/purchase-requests/new", label: "購買依頼を登録" }
      }
      empty="条件に一致する購買依頼はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "依頼番号・使い道・品名・依頼者" },
        { type: "select", name: "status", label: "状態", options: filterOptionsOf(STATUS_FILTERS) },
        { type: "select", name: "department", label: "依頼部署", options: recordFilterOptions(departments) },
        {
          type: "select",
          name: "source",
          label: "作成の方法",
          options: filterOptionsOf(PURCHASE_REQUEST_SOURCE_LABELS),
        },
        { type: "date", name: "from", label: "依頼日(から)" },
        { type: "date", name: "to", label: "依頼日(まで)" },
      ]}
      columns={[
        {
          label: "依頼番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/purchase-requests/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <RequestProgressBadge progress={requestProgress(row)} /> },
        { label: "依頼日", sortKey: "requestDate", value: (row) => formatDate(row.requestDate) },
        { label: "使い道・理由", value: (row) => row.purpose },
        {
          label: "内容",
          value: ({ lines }) => `${lines[0]?.name ?? ""}${lines.length > 1 ? ` ほか${lines.length - 1}件` : ""}`,
        },
        { label: "依頼部署", value: (row) => row.department?.name ?? "–" },
        { label: "依頼者", value: (row) => row.createdBy?.name ?? "–" },
        showPrice && {
          label: "見込みの金額",
          sortKey: "totalAmount",
          align: "right",
          value: (row) => formatYen(row.totalAmount),
        },
      ]}
    >
      <RequestNav current="/purchase-requests" />
    </DataList>
  );
}
