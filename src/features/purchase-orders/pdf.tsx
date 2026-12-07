import "server-only";
import type { PurchaseOrderDetail } from "@/features/purchase-orders/queries";
import { PURCHASE_TAX_ROUNDING } from "@/features/purchase-orders/schema";
import type { CompanySettingInput } from "@/features/settings/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { summarizeTax, taxRateLabel } from "@/lib/money";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { BusinessDocument, yen } from "@/server/pdf/business-document";

export function PurchaseOrderPdf({ order, company }: { order: PurchaseOrderDetail; company: CompanySettingInput }) {
  const { supplier } = order;
  const isOrdered = order.status === "ORDERED" || order.status === "COMPLETED";
  return (
    <BusinessDocument
      title={order.type === "SUBCONTRACT" ? "外注加工注文書" : "注文書"}
      number={order.number}
      date={order.orderDate}
      to={{
        name: supplier.name,
        postalCode: supplier.postalCode,
        address: supplier.address,
        contactName: supplier.contactName,
      }}
      company={company}
      staffName={order.createdBy?.name}
      greeting="下記のとおり、注文いたします。"
      total={{ label: "注文金額", value: order.totalAmount }}
      details={[
        ["納入場所", order.deliveryPlace],
        ["支払条件", formatPaymentTerms(supplier)],
      ]}
      columns={[
        { label: "No.", flex: 0.4, align: "right", value: (line) => String(line.lineNumber) },
        { label: "品名", flex: 2.6, value: (line) => line.name },
        { label: "材質・仕様", flex: 1.7, value: (line) => line.specification },
        { label: "納期", flex: 1.2, value: (line) => formatDate(line.dueDate) },
        { label: "数量", flex: 1, align: "right", value: (line) => `${formatDecimal(line.quantity)} ${line.unit}` },
        { label: "単価", flex: 1.1, align: "right", value: (line) => formatDecimal(line.unitPrice) },
        { label: "税率", flex: 0.8, align: "right", value: (line) => taxRateLabel(line.taxRate) },
        { label: "金額", flex: 1.3, align: "right", value: (line) => yen(line.amount) },
      ]}
      rows={order.lines}
      tax={summarizeTax(order.lines, PURCHASE_TAX_ROUNDING)}
      notes={order.notes}
      watermark={isOrdered ? undefined : order.status === "CANCELLED" ? "取消" : "未承認"}
    />
  );
}
