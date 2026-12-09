import "server-only";
import { limitsText } from "@/features/inspection-standards/columns";
import type { InspectedItemOption } from "@/features/inspection-standards/actions";
import type { LookupOption } from "@/features/lookup/types";
import { type DefectReportDetail, findInspectionSource, findWorkLogSource } from "@/features/defect-reports/queries";
import type { DefectReportFormValues } from "@/features/defect-reports/schema";
import { businessToday, toIsoDate } from "@/lib/format";

type Prefill = {
  values: DefectReportFormValues;
  item: InspectedItemOption | null;
  reporter: LookupOption | null;
  /** 元の記録を表す短い文 */
  description: string;
  cancelHref: string;
};

const blank = (reporter: LookupOption | null): DefectReportFormValues => ({
  source: "CUSTOMER",
  occurredOn: businessToday(),
  inspectionId: "",
  workLogId: "",
  itemId: "",
  productionNumber: "",
  customerId: "",
  supplierId: "",
  defectCategoryId: "",
  quantity: "",
  description: "",
  reporterId: reporter?.id ?? "",
});

/** 検査か作業実績から開いたときは、その記録の内容を入力済みにする */
export async function newDefectReport(
  query: { inspection?: string; workLog?: string },
  self: LookupOption | null,
): Promise<Prefill> {
  const inspection = query.inspection ? await findInspectionSource(query.inspection) : null;
  if (inspection) {
    const { item, inspector, defects, measurements } = inspection;
    return {
      item,
      reporter: inspector,
      description: `${inspection.number}の結果を引き継いでいます。`,
      cancelHref: `/inspections/${inspection.id}`,
      values: {
        ...blank(inspector),
        source: "INSPECTION",
        occurredOn: toIsoDate(inspection.inspectionDate),
        inspectionId: inspection.id,
        itemId: item.id,
        productionNumber: inspection.productionOrder?.number ?? "",
        supplierId: inspection.goodsReceiptLine?.goodsReceipt.supplier.id ?? "",
        defectCategoryId: defects[0]?.defectCategoryId ?? "",
        quantity: inspection.defectQuantity.gt(0) ? inspection.defectQuantity.toString() : "",
        description: [
          ...measurements.map((line) =>
            [
              `${line.name}が基準外です`,
              line.measuredValue && `測定値 ${line.measuredValue}${line.unit}`,
              limitsText(line) && `規格 ${limitsText(line)}`,
            ]
              .filter(Boolean)
              .join("、"),
          ),
          ...defects.flatMap((line) => (line.notes ? [`${line.defectCategory.name}: ${line.notes}`] : [])),
        ].join("\n"),
      },
    };
  }
  const log = query.workLog ? await findWorkLogSource(query.workLog) : null;
  if (log) {
    const { productionOrder, process } = log.operation;
    return {
      item: productionOrder.item,
      reporter: log.employee,
      description: `${productionOrder.number} ${process.name}の作業実績を引き継いでいます。`,
      cancelHref: `/work-logs/${log.id}`,
      values: {
        ...blank(log.employee),
        source: "PRODUCTION",
        occurredOn: toIsoDate(log.workDate),
        workLogId: log.id,
        itemId: productionOrder.item.id,
        productionNumber: productionOrder.number,
        defectCategoryId: log.defectCategoryId ?? "",
        quantity: log.defectQuantity.toString(),
        description: log.notes,
      },
    };
  }
  return {
    item: null,
    reporter: self,
    description: "検査や作業実績で見つけた不適合は、その詳細画面から報告すると、内容を引き継げます。",
    cancelHref: "/defect-reports",
    values: blank(self),
  };
}

export const defectReportFormValues = (row: DefectReportDetail): DefectReportFormValues => ({
  source: row.source,
  occurredOn: toIsoDate(row.occurredOn),
  inspectionId: row.inspectionId ?? "",
  workLogId: row.workLogId ?? "",
  itemId: row.itemId,
  productionNumber: row.productionOrder?.number ?? "",
  customerId: row.customerId ?? "",
  supplierId: row.supplierId ?? "",
  defectCategoryId: row.defectCategoryId,
  quantity: row.quantity.toString(),
  description: row.description,
  reporterId: row.reporterId,
});
