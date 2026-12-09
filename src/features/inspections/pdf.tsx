import "server-only";
import { Text } from "@react-pdf/renderer";
import { limitsText } from "@/features/inspection-standards/columns";
import { passedQuantity } from "@/features/inspections/columns";
import type { InspectionDetail } from "@/features/inspections/queries";
import { INSPECTION_RESULT } from "@/features/inspections/schema";
import { productSpecification } from "@/features/lookup/options";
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
        ["判定", INSPECTION_RESULT[inspection.result].label],
        ["検査数", quantity(inspection.quantity)],
        ["合格", quantity(passedQuantity(inspection))],
        ["不合格", quantity(inspection.defectQuantity)],
        ["検査した人", inspection.inspector.name],
        ["承認した人", inspection.approvedBy?.name ?? ""],
        ["検査基準", inspection.standard ? `第${inspection.standard.revision}版` : ""],
      ]}
    >
      <PdfSection title="測定の結果">
        <LinesTable
          columns={[
            { label: "検査項目", flex: 1.8, value: (line) => line.name },
            { label: "測定の方法", flex: 1.5, value: (line) => line.method || "–" },
            {
              label: "規格・合格の基準",
              flex: 2.6,
              value: (line) => [limitsText(line), line.criteria].filter(Boolean).join(" / ") || "–",
            },
            {
              label: "測定値",
              flex: 1.2,
              align: "right",
              value: (line) => (line.measuredValue ? `${line.measuredValue} ${line.unit}` : "–"),
            },
            { label: "判定", flex: 0.8, value: (line) => (line.isPassed ? "合格" : "不合格") },
            { label: "備考", flex: 1.5, value: (line) => line.notes },
          ]}
          rows={inspection.measurements}
        />
      </PdfSection>
      {inspection.defects.length > 0 && (
        <PdfSection title="不合格の内訳(納入数には含めません)">
          <LinesTable
            columns={[
              { label: "不良の分類", flex: 1.5, value: (line) => line.defectCategory.name },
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
