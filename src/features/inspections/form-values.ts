import "server-only";
import type { StandardDetail } from "@/features/inspection-standards/queries";
import type { InspectionDetail } from "@/features/inspections/queries";
import type { InspectionFormValues } from "@/features/inspections/schema";
import { toIsoDate } from "@/lib/format";

type MeasurementRow = InspectionDetail["measurements"][number];
type MeasurementValues = InspectionFormValues["measurements"][number];
type StandardItem = StandardDetail["items"][number];

const limitsOf = (line: Pick<StandardItem, "name" | "lowerLimit" | "upperLimit" | "unit">) => ({
  name: line.name,
  lowerLimit: line.lowerLimit?.toString() ?? "",
  upperLimit: line.upperLimit?.toString() ?? "",
  unit: line.unit,
});

const EMPTY_RESULT = { measuredValue: "", judgement: "PASS", notes: "" } as const;

/** 検査基準の項目から、測定値を入力する行を作る */
export const standardMeasurements = (items: StandardItem[]): MeasurementValues[] =>
  items.map((item) => ({ ...limitsOf(item), ...EMPTY_RESULT, standardItemId: item.id }));

/** 前回の検査から、検査項目と規格だけを引き継ぐ */
export const inheritedMeasurements = (lines: MeasurementRow[]): MeasurementValues[] =>
  lines.map((line) => ({ ...limitsOf(line), ...EMPTY_RESULT, standardItemId: "" }));

const recordedMeasurement = (line: MeasurementRow): MeasurementValues => ({
  ...limitsOf(line),
  standardItemId: line.standardItemId ?? "",
  measuredValue: line.measuredValue?.toString() ?? "",
  judgement: line.isPassed ? "PASS" : "FAIL",
  notes: line.notes,
});

export const inspectionFormValues = (row: InspectionDetail): InspectionFormValues => ({
  type: row.type,
  targetId: (row.goodsReceiptLineId ?? row.operationId ?? row.productionOrderId)!,
  warehouseId: row.warehouseId ?? "",
  inspectionDate: toIsoDate(row.inspectionDate),
  inspectorId: row.inspectorId,
  standardId: row.standardId ?? "",
  quantity: row.quantity.toString(),
  notes: row.notes,
  measurements: row.measurements.map(recordedMeasurement),
  defects: row.defects.map((line) => ({
    defectCategoryId: line.defectCategoryId,
    quantity: line.quantity.toString(),
    notes: line.notes,
  })),
  rejectScope: row.rejectsLot ? "LOT" : "DEFECTS",
  disposition: row.disposition ?? "",
});

/** 入力画面で、検査基準の内容を示すための情報 */
export const standardNotice = (
  standard: Pick<StandardDetail, "id" | "revision" | "allowedDefectRate" | "items" | "sampling"> & {
    sampleSize: { toString(): string } | null;
  },
) => ({
  id: standard.id,
  revision: standard.revision,
  sampleSize: standard.sampleSize?.toString() ?? null,
  allowedDefectRate: standard.allowedDefectRate.toString(),
  items: standard.items.map(({ id, method, criteria }) => ({ id, method, criteria })),
});

export type StandardNotice = ReturnType<typeof standardNotice>;
