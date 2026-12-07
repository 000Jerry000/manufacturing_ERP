import "server-only";
import type { InvoiceDetail } from "@/features/invoices/queries";
import { SALE_TYPE_LABELS } from "@/features/sales/schema";
import type { CompanySettingInput } from "@/features/settings/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { taxRateLabel, toDecimal } from "@/lib/money";
import { BusinessDocument, yen } from "@/server/pdf/business-document";

/** 適格請求書の記載事項(登録番号、取引日、税率ごとの対象額と消費税額)を満たす請求書 */
export function InvoicePdf({ invoice, company }: { invoice: InvoiceDetail; company: CompanySettingInput }) {
  const { customer } = invoice;
  const rows = invoice.sales.flatMap(({ sale }) => sale.lines.map((line) => ({ ...line, sale })));
  const carriedOver = toDecimal(invoice.carriedOver);
  return (
    <BusinessDocument
      title="請求書"
      number={invoice.number}
      date={invoice.issueDate}
      to={{ name: customer.name, postalCode: customer.postalCode, address: customer.address }}
      company={company}
      showRegistrationNumber
      greeting="下記のとおり、ご請求申し上げます。"
      total={{ label: "ご請求金額", value: invoice.totalAmount }}
      details={[
        ["締日", formatDate(invoice.closingDate)],
        ["お支払期限", formatDate(invoice.dueDate)],
        [
          "お振込先",
          company.bankName &&
            `${company.bankName} ${company.bankBranch} ${company.bankAccountType} ${company.bankAccountNumber} ${company.bankAccountHolder}`,
        ],
      ]}
      columns={[
        { label: "取引日", flex: 1.1, value: ({ sale }) => formatDate(sale.salesDate) },
        { label: "納品書番号", flex: 1.4, value: ({ sale }) => sale.shipment.number },
        {
          label: "品名",
          flex: 2.8,
          value: ({ sale, name }) => (sale.type === "RETURN" ? `${SALE_TYPE_LABELS.RETURN}: ${name}` : name),
        },
        { label: "数量", flex: 0.9, align: "right", value: (line) => `${formatDecimal(line.quantity)} ${line.unit}` },
        { label: "単価", flex: 1.1, align: "right", value: (line) => formatDecimal(line.unitPrice) },
        { label: "税率", flex: 0.8, align: "right", value: (line) => taxRateLabel(line.taxRate) },
        { label: "金額", flex: 1.2, align: "right", value: (line) => yen(line.amount) },
      ]}
      rows={rows}
      tax={{
        subtotal: toDecimal(invoice.subtotal),
        taxes: invoice.taxes.map((row) => ({
          taxRate: row.taxRate,
          taxableAmount: toDecimal(row.taxableAmount),
          taxAmount: toDecimal(row.taxAmount),
        })),
        taxAmount: toDecimal(invoice.taxAmount),
        totalAmount: toDecimal(invoice.totalAmount),
      }}
      extraSummary={
        carriedOver.gt(0)
          ? [
              ["前回までの未入金", yen(carriedOver)],
              ["お支払いの合計", yen(carriedOver.add(toDecimal(invoice.totalAmount)))],
            ]
          : undefined
      }
      notes={invoice.notes}
      watermark={invoice.cancelledAt ? "取消" : undefined}
    />
  );
}
