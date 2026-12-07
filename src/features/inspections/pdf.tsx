import "server-only";
import { Text } from "@react-pdf/renderer";
import { passedQuantity } from "@/features/inspections/columns";
import type { InspectionDetail } from "@/features/inspections/queries";
import { productSpecification } from "@/features/lookup/options";
import { DEFECT_TYPE_LABELS } from "@/features/work-logs/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { LinesTable } from "@/server/pdf/business-document";
import { InternalDocument, PdfSection } from "@/server/pdf/internal-document";

/** 検査成績書。製品に添えて、得意先にも渡せるようにする */
export function InspectionPdf({ inspection, companyName }: { inspection: InspectionDetail; companyName: string }) {
  const { item, productionOrder } = inspection;
  const quantity = (value: { toString(): string }) => `${formatDecimal(value)} ${item.unit}`;
  return (
    <InternalDocument
      title="検査成績書"
      number={inspection.number}
      companyName={companyName}
      meta={[
        ["得意先", productionOrder?.salesOrderLine?.salesOrder.customer.name ?? ""],
        ["受注番号", productionOrder?.salesOrderLine?.salesOrder.number ?? ""],
        ["製品名", item.name],
        ["図番", item.product ? productSpecification(item.product) : ""],
        ["製品コード", item.code],
        ["製造番号", productionOrder?.number ?? ""],
        ["検査日", formatDate(inspection.inspectionDate)],
        ["検査数", quantity(inspection.quantity)],
        ["合格", quantity(passedQuantity(inspection))],
        ["不合格", quantity(inspection.defectQuantity)],
        ["検査した人", inspection.inspector.name],
        ["承認した人", inspection.approvedBy?.name ?? ""],
      ]}
    >
      <PdfSection title="測定の結果">
        <LinesTable
          columns={[
            { label: "検査項目", flex: 2.2, value: (line) => line.name },
            {
              label: "規格",
              flex: 2,
              value: (line) =>
                line.lowerLimit === null && line.upperLimit === null
                  ? "–"
                  : `${line.lowerLimit ?? ""} 〜 ${line.upperLimit ?? ""} ${line.unit}`,
            },
            {
              label: "測定値",
              flex: 1.2,
              align: "right",
              value: (line) => (line.measuredValue ? `${line.measuredValue} ${line.unit}` : "–"),
            },
            { label: "判定", flex: 0.8, value: (line) => (line.isPassed ? "合格" : "不合格") },
            { label: "備考", flex: 2, value: (line) => line.notes },
          ]}
          rows={inspection.measurements}
        />
      </PdfSection>
      {inspection.defects.length > 0 && (
        <PdfSection title="不合格の内訳(納入数には含めません)">
          <LinesTable
            columns={[
              { label: "不良の種類", flex: 1.5, value: (line) => DEFECT_TYPE_LABELS[line.type] },
              { label: "数量", flex: 1, align: "right", value: (line) => quantity(line.quantity) },
              { label: "内容", flex: 3, value: (line) => line.notes },
            ]}
            rows={inspection.defects}
          />
        </PdfSection>
      )}
      {inspection.notes && (
        <PdfSection title="備考">
          <Text style={{ marginTop: 12 }}>{inspection.notes}</Text>
        </PdfSection>
      )}
    </InternalDocument>
  );
}
