import "server-only";
import type { InspectionDetail } from "@/features/inspections/queries";
import type { InspectionFormValues } from "@/features/inspections/schema";
import { toIsoDate } from "@/lib/format";

type MeasurementRow = InspectionDetail["measurements"][number];

/** 検査項目と規格だけを引き継ぐ場合は、測定値を空にする */
export const toMeasurementValues = (
  line: MeasurementRow,
  options: { keepResult: boolean },
): InspectionFormValues["measurements"][number] => ({
  name: line.name,
  lowerLimit: line.lowerLimit?.toString() ?? "",
  upperLimit: line.upperLimit?.toString() ?? "",
  unit: line.unit,
  measuredValue: options.keepResult ? (line.measuredValue?.toString() ?? "") : "",
  judgement: options.keepResult && !line.isPassed ? "FAIL" : "PASS",
  notes: options.keepResult ? line.notes : "",
});

export const inspectionFormValues = (row: InspectionDetail): InspectionFormValues => ({
  type: row.type,
  targetId: (row.goodsReceiptLineId ?? row.operationId ?? row.productionOrderId)!,
  warehouseId: row.warehouseId ?? "",
  inspectionDate: toIsoDate(row.inspectionDate),
  inspectorId: row.inspectorId,
  quantity: row.quantity.toString(),
  notes: row.notes,
  measurements: row.measurements.map((line) => toMeasurementValues(line, { keepResult: true })),
  defects: row.defects.map((line) => ({ type: line.type, quantity: line.quantity.toString(), notes: line.notes })),
});
