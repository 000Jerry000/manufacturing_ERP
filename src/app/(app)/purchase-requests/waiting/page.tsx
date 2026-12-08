import type { Metadata } from "next";
import { ListFilters } from "@/components/common/data-list";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import { loadCalendar } from "@/features/calendar/service";
import { canViewMaterialCost } from "@/features/items/access";
import { listWaitingLines } from "@/features/purchase-requests/queries";
import { RequestNav } from "@/features/purchase-requests/request-nav";
import { waitingLineListSchema } from "@/features/purchase-requests/schema";
import { WaitingForm } from "@/features/purchase-requests/waiting-form";
import { listSupplierOptions } from "@/features/suppliers/queries";
import { recordFilterOptions } from "@/lib/fields";
import { businessToday, formatDate, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "発注待ちの購買依頼" };

const PATH = "/purchase-requests/waiting";

export default async function WaitingRequestsPage({ searchParams }: PageProps<"/purchase-requests/waiting">) {
  const { permissions } = await requirePermission("purchaseRequests.view");
  const params = waitingLineListSchema.parse(await searchParams);
  const [lines, suppliers, calendar] = await Promise.all([
    listWaitingLines(params),
    listSupplierOptions(),
    loadCalendar(db),
  ]);
  const showPrice = canViewMaterialCost(permissions);
  const today = businessToday();

  return (
    <>
      <PageHeader
        title="発注待ちの購買依頼"
        description="承認された依頼の明細を選び、仕入先ごとにまとめて発注書を作ります。"
        trail={[{ label: "購買管理" }, { label: "購買依頼", href: "/purchase-requests" }]}
        actions={<ExportButtons path={`${PATH}/export`} params={params} />}
      />
      <RequestNav current={PATH} />
      <ListFilters
        path={PATH}
        params={params}
        filters={[
          { type: "text", name: "q", label: "依頼番号・使い道・材料コード・品名" },
          { type: "select", name: "supplier", label: "希望の仕入先", options: recordFilterOptions(suppliers) },
          { type: "date", name: "dueFrom", label: "希望納期(から)" },
          { type: "date", name: "dueTo", label: "希望納期(まで)" },
        ]}
      />
      <WaitingForm
        // 条件を変えたら、選択をやり直す
        key={JSON.stringify(params)}
        canOrder={permissions.has("purchaseOrders.edit")}
        sorting={{ path: PATH, state: params }}
        rows={lines.map((line) => ({
          id: line.id,
          requestId: line.purchaseRequest.id,
          requestNumber: line.purchaseRequest.number,
          requestedBy: [line.purchaseRequest.department?.name, line.purchaseRequest.createdBy?.name]
            .filter(Boolean)
            .join(" "),
          purpose: line.purchaseRequest.purpose,
          itemCode: line.item?.code ?? "",
          name: line.name,
          specification: line.specification,
          quantity: line.quantity.toString(),
          unit: line.unit,
          amount: showPrice ? line.amount.toString() : null,
          desiredDate: formatDate(line.desiredDate),
          isLate: calendar.shift(today, line.item?.leadTimeDays ?? 0) > toIsoDate(line.desiredDate),
          supplier: line.supplier?.isActive
            ? { id: line.supplier.id, code: line.supplier.code, name: line.supplier.name }
            : null,
        }))}
      />
    </>
  );
}
