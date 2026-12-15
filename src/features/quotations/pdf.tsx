import "server-only";
import { breakdownOf } from "@/features/process-steps/calculation";
import type { QuotationDetail } from "@/features/quotations/queries";
import type { CompanySettingInput } from "@/features/settings/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { type Decimal, discountTotal, summarizeTax, taxRateLabel } from "@/lib/money";
import { BusinessDocument, type PdfColumn, salesPriceColumns, yen } from "@/server/pdf/business-document";

type Line = QuotationDetail["lines"][number];
/** 明細の行と、その下に並べる内訳の行 */
type Row = { line: Line; part?: { label: string; amount: Decimal } };

const lineColumn = (column: PdfColumn<Line>): PdfColumn<Row> => ({
  ...column,
  value: ({ line, part }) => (part ? "" : column.value(line)),
});

type QuotationPdfProps = {
  quotation: QuotationDetail;
  company: CompanySettingInput;
  /** 明細の下に、工程ごとの金額、材料費、諸経費を載せる */
  withBreakdown?: boolean;
  requiresApproval?: boolean;
};

export function QuotationPdf({
  quotation,
  company,
  withBreakdown = false,
  requiresApproval = true,
}: QuotationPdfProps) {
  const rows = quotation.lines.flatMap((line): Row[] => [
    { line },
    ...(withBreakdown ? breakdownOf(line).map((part) => ({ line, part })) : []),
  ]);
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
        lineColumn({ label: "No.", flex: 0.4, align: "right", value: (line) => String(line.lineNumber) }),
        { label: "品名", flex: 3, value: ({ line, part }) => (part ? `  ${part.label}` : line.name) },
        lineColumn({ label: "図番・仕様", flex: 1.8, value: (line) => line.specification }),
        lineColumn({
          label: "数量",
          flex: 1,
          align: "right",
          value: (line) => `${formatDecimal(line.quantity)} ${line.unit}`,
        }),
        ...salesPriceColumns(quotation.lines).map(lineColumn),
        // 内訳は、明細の金額と二重に数えないよう、金額とは別の列に載せる
        ...(rows.some((row) => row.part)
          ? [
              {
                label: "内訳",
                flex: 1.1,
                align: "right" as const,
                value: ({ part }: Row) => (part ? formatDecimal(part.amount) : ""),
              },
            ]
          : []),
        lineColumn({ label: "税率", flex: 0.8, align: "right", value: (line) => taxRateLabel(line.taxRate) }),
        lineColumn({ label: "金額", flex: 1.3, align: "right", value: (line) => yen(line.amount) }),
      ]}
      rows={rows}
      tax={summarizeTax(quotation.lines, quotation.taxRounding)}
      discount={discountTotal(quotation.lines)}
      notes={quotation.notes}
      watermark={isApproved ? undefined : requiresApproval ? "未承認" : "作成中"}
    />
  );
}
