import "server-only";
import { type InvoiceDetail, closingBalanceOf, invoiceTaxOf } from "@/features/invoices/queries";
import { SALE_TYPE_LABELS } from "@/features/sales/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { taxRateLabel } from "@/lib/money";
import { BusinessDocument, salesPriceColumns, yen } from "@/server/pdf/business-document";

/** 適格請求書の記載事項(登録番号、取引日、税率ごとの対象額と消費税額)を満たす請求書 */
export function InvoicePdf({ invoice }: { invoice: InvoiceDetail }) {
  // 締めの請求書は、前回の請求からの繰越を含めた合計を請求する
  const balance = invoice.billingType === "CLOSING" ? closingBalanceOf(invoice) : null;
  return (
    <BusinessDocument
      title="請求書"
      number={invoice.number}
      date={invoice.issueDate}
      to={{
        name: invoice.customerName,
        postalCode: invoice.customerPostalCode,
        address: invoice.customerAddress,
      }}
      company={{
        name: invoice.issuerName,
        postalCode: invoice.issuerPostalCode,
        address: invoice.issuerAddress,
        phone: invoice.issuerPhone,
        fax: invoice.issuerFax,
        invoiceRegistrationNumber: invoice.issuerRegistrationNumber,
      }}
      showRegistrationNumber
      greeting="下記のとおり、ご請求申し上げます。"
      total={balance ? { label: "今回御請求額", value: balance.billed } : { label: "ご請求金額", value: invoice.totalAmount }}
      summaryBoxes={
        balance
          ? [
              ["前回御請求額", yen(balance.previousBilled)],
              ["御入金額", yen(balance.received)],
              ["繰越金額", yen(balance.carriedOver)],
              ["今回御買上額", yen(balance.subtotal)],
              ["消費税額", yen(balance.taxAmount)],
              ["今回御請求額", yen(balance.billed)],
            ]
          : undefined
      }
      details={[
        ...(invoice.billingType === "CLOSING" ? ([["締日", formatDate(invoice.closingDate)]] as const) : []),
        ["お支払期限", formatDate(invoice.dueDate)],
        ["お振込先", invoice.bankAccount],
      ]}
      columns={[
        { label: "取引日", flex: 1.1, value: (line) => formatDate(line.salesDate) },
        { label: "納品書番号", flex: 1.4, value: (line) => line.shipmentNumber },
        {
          label: "品名",
          flex: 2.8,
          value: ({ saleType, name }) => (saleType === "RETURN" ? `${SALE_TYPE_LABELS.RETURN}: ${name}` : name),
        },
        { label: "数量", flex: 0.9, align: "right", value: (line) => `${formatDecimal(line.quantity)} ${line.unit}` },
        ...salesPriceColumns(invoice.lines),
        { label: "税率", flex: 0.8, align: "right", value: (line) => taxRateLabel(line.taxRate) },
        { label: "金額", flex: 1.2, align: "right", value: (line) => yen(line.amount) },
      ]}
      rows={invoice.lines}
      tax={invoiceTaxOf(invoice)}
      notes={invoice.notes}
      watermark={invoice.cancelledAt ? "取消" : undefined}
    />
  );
}
