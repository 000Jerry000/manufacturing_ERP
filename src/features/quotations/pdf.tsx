import "server-only";
import type { QuotationDetail } from "@/features/quotations/queries";
import type { CompanySettingInput } from "@/features/settings/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { discountTotal, summarizeTax, taxRateLabel } from "@/lib/money";
import { BusinessDocument, salesPriceColumns, yen } from "@/server/pdf/business-document";

export function QuotationPdf({ quotation, company }: { quotation: QuotationDetail; company: CompanySettingInput }) {
  const isApproved = !["DRAFT", "PENDING", "REJECTED"].includes(quotation.status);
  return (
    <BusinessDocument
      title="御見積書"
      number={quotation.number}
      date={quotation.issueDate}
      to={{
        name: quotation.customer.name,
        department: quotation.customer.contactDepartment,
        contactName: quotation.customer.contactName,
      }}
      company={company}
      staffName={quotation.salesRep?.name}
      greeting="下記のとおり、お見積り申し上げます。"
      total={{ label: "御見積金額", value: quotation.totalAmount }}
      details={[
        ["件名", quotation.subject],
        ["納期", quotation.deliveryTerms],
        ["受渡場所", quotation.deliveryPlace],
        ["お支払条件", quotation.paymentTerms],
        ["有効期限", formatDate(quotation.validUntil)],
      ]}
      columns={[
        { label: "No.", flex: 0.4, align: "right", value: (line) => String(line.lineNumber) },
        { label: "品名", flex: 3, value: (line) => line.name },
        { label: "図番・仕様", flex: 1.8, value: (line) => line.specification },
        { label: "数量", flex: 1, align: "right", value: (line) => `${formatDecimal(line.quantity)} ${line.unit}` },
        ...salesPriceColumns(quotation.lines),
        { label: "税率", flex: 0.8, align: "right", value: (line) => taxRateLabel(line.taxRate) },
        { label: "金額", flex: 1.3, align: "right", value: (line) => yen(line.amount) },
      ]}
      rows={quotation.lines}
      tax={summarizeTax(quotation.lines, quotation.taxRounding)}
      discount={discountTotal(quotation.lines)}
      notes={quotation.notes}
      watermark={isApproved ? undefined : "未承認"}
    />
  );
}
