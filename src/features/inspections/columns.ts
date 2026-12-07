import type { InspectionDetail } from "@/features/inspections/queries";
import { INSPECTION_STATUS, INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { DEFECT_TYPE_LABELS } from "@/features/work-logs/schema";
import type { Column } from "@/lib/audit";
import { formatDate, formatDecimal } from "@/lib/format";

export const passedQuantity = (row: Pick<InspectionDetail, "quantity" | "defectQuantity">) =>
  row.quantity.sub(row.defectQuantity);

/** 検査の対象を表す短い文 */
export const inspectionTarget = (row: InspectionDetail) =>
  row.goodsReceiptLine
    ? `${row.goodsReceiptLine.goodsReceipt.number} ${row.goodsReceiptLine.goodsReceipt.supplier.name}`
    : [row.productionOrder?.number, row.operation?.process.name].filter(Boolean).join(" ");

export const INSPECTION_COLUMNS: readonly Column<InspectionDetail>[] = [
  ["検査番号", (row) => row.number],
  ["種類", (row) => INSPECTION_TYPE_LABELS[row.type]],
  ["検査日", (row) => formatDate(row.inspectionDate)],
  ["検査した人", (row) => row.inspector.name],
  ["品目コード", (row) => row.item.code],
  ["品名", (row) => row.item.name],
  ["対象", inspectionTarget],
  ["検査数", (row) => row.quantity.toString(), "number"],
  ["合格数", (row) => passedQuantity(row).toString(), "number"],
  ["不合格数", (row) => row.defectQuantity.toString(), "number"],
  ["単位", (row) => row.item.unit],
  [
    "不合格の内訳",
    (row) => row.defects.map((line) => `${DEFECT_TYPE_LABELS[line.type]} ${formatDecimal(line.quantity)}`).join("、"),
  ],
  ["備考", (row) => row.notes],
  ["状態", (row) => INSPECTION_STATUS[row.status].label],
];

/** 監査ログには、測定結果も 1 行ずつ残す */
export const describeMeasurements = (row: InspectionDetail): Record<string, string> =>
  Object.fromEntries(
    row.measurements.map((line) => [
      `項目${line.lineNumber}`,
      [
        line.name,
        (line.lowerLimit ?? line.upperLimit) && `規格 ${line.lowerLimit ?? ""}〜${line.upperLimit ?? ""}${line.unit}`,
        line.measuredValue && `測定値 ${line.measuredValue}${line.unit}`,
        line.isPassed ? "合格" : "不合格",
      ]
        .filter(Boolean)
        .join(" / "),
    ]),
  );
