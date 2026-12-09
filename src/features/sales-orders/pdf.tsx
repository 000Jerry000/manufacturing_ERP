import "server-only";
import type { SalesOrderDetail } from "@/features/sales-orders/queries";
import type { CompanySettingInput } from "@/features/settings/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { discountTotal, summarizeTax, taxRateLabel } from "@/lib/money";
import { BusinessDocument, salesPriceColumns, yen } from "@/server/pdf/business-document";

export function SalesOrderPdf({ order, company }: { order: SalesOrderDetail; company: CompanySettingInput }) {
  const isConfirmed = order.status === "CONFIRMED" || order.status === "COMPLETED";
  return (
    <BusinessDocument
      title="注文請書"
      number={order.number}
      date={order.orderDate}
      to={{
        name: order.customer.name,
        department: order.customer.contactDepartment,
        contactName: order.customer.contactName,
      }}
      company={company}
      staffName={order.salesRep?.name}
      greeting="下記のとおり、ご注文をお請けいたしました。"
      total={{ label: "ご注文金額", value: order.totalAmount }}
      details={[
        ["件名", order.subject],
        ["貴注文番号", order.customerOrderNumber],
        ["納入先", order.deliveryPlace],
      ]}
      columns={[
        { label: "No.", flex: 0.4, align: "right", value: (line) => String(line.lineNumber) },
        { label: "品名", flex: 2.6, value: (line) => line.name },
        { label: "図番・仕様", flex: 1.7, value: (line) => line.specification },
        { label: "納期", flex: 1.2, value: (line) => formatDate(line.dueDate) },
        { label: "数量", flex: 1, align: "right", value: (line) => `${formatDecimal(line.quantity)} ${line.unit}` },
        ...salesPriceColumns(order.lines),
        { label: "税率", flex: 0.8, align: "right", value: (line) => taxRateLabel(line.taxRate) },
        { label: "金額", flex: 1.3, align: "right", value: (line) => yen(line.amount) },
      ]}
      rows={order.lines}
      tax={summarizeTax(order.lines, order.taxRounding)}
      discount={discountTotal(order.lines)}
      notes={order.notes}
      watermark={isConfirmed ? undefined : order.status === "CANCELLED" ? "取消" : "未確定"}
    />
  );
}
