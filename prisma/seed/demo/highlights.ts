import { listLeaveRequests } from "@/features/attendance/leave-queries";
import { leaveListSchema } from "@/features/attendance/schema";
import { listInvoices } from "@/features/invoices/queries";
import { invoiceListSchema } from "@/features/invoices/schema";
import { listProductionOrders } from "@/features/production/queries";
import { productionListSchema } from "@/features/production/schema";
import { listPurchaseOrders } from "@/features/purchase-orders/queries";
import { purchaseOrderListSchema } from "@/features/purchase-orders/schema";
import { listPurchaseRequests } from "@/features/purchase-requests/queries";
import { purchaseRequestListSchema } from "@/features/purchase-requests/schema";
import { listQuotations } from "@/features/quotations/queries";
import { quotationListSchema } from "@/features/quotations/schema";
import { listSalesOrders } from "@/features/sales-orders/queries";
import { salesOrderListSchema } from "@/features/sales-orders/schema";

/** 発表で開く一覧と、状態で絞り込む方法 */
const LISTS = {
  見積: { path: "/quotations", find: (status) => listQuotations(quotationListSchema.parse({ status })) },
  受注: { path: "/sales-orders", find: (status) => listSalesOrders(salesOrderListSchema.parse({ status })) },
  製造指示: { path: "/production-orders", find: (status) => listProductionOrders(productionListSchema.parse({ status })) },
  購買依頼: { path: "/purchase-requests", find: (status) => listPurchaseRequests(purchaseRequestListSchema.parse({ status })) },
  発注: { path: "/purchase-orders", find: (status) => listPurchaseOrders(purchaseOrderListSchema.parse({ status })) },
  請求: { path: "/invoices", find: (status) => listInvoices(invoiceListSchema.parse({ status })) },
  休暇: { path: "/leaves", find: (status) => listLeaveRequests(leaveListSchema.parse({ status })) },
} satisfies Record<string, { path: string; find: (status: string) => Promise<{ total: number; rows: object[] }> }>;

/** 発表で見せる状態と、その状態の伝票がある一覧 */
const STATUSES: Record<string, [document: keyof typeof LISTS, status: string][]> = {
  承認待ち: [["見積", "PENDING"], ["受注", "PENDING"], ["購買依頼", "PENDING"], ["休暇", "PENDING"]],
  進行中: [["製造指示", "IN_PROGRESS"], ["受注", "CONFIRMED"]],
  完了: [["製造指示", "COMPLETED"], ["受注", "COMPLETED"]],
  遅延: [["受注", "LATE"], ["製造指示", "LATE"], ["発注", "LATE"]],
  承認済: [["見積", "APPROVED"], ["購買依頼", "WAITING"], ["休暇", "APPROVED"]],
  "差戻し・却下": [["見積", "REJECTED"], ["休暇", "REJECTED"]],
  一部入金: [["請求", "PARTIAL"]],
  入金済: [["請求", "PAID"]],
};

/** 状態ごとの件数。画面の一覧と同じ条件で数えるため、href を開くと同じ件数が出る */
export async function listHighlights() {
  return Promise.all(
    Object.entries(STATUSES).flatMap(([label, lists]) =>
      lists.map(async ([document, status]) => {
        const { path, find } = LISTS[document];
        const { total, rows } = await find(status);
        // 休暇には、伝票番号がない
        const example = rows[0] && "number" in rows[0] ? rows[0].number : null;
        return { label, document, href: `${path}?status=${status}`, count: total, example };
      }),
    ),
  );
}
