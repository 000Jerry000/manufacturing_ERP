import { limitsText } from "@/features/inspection-standards/columns";
import type { InspectionDetail, MeasurementHistoryRow } from "@/features/inspections/queries";
import {
  INSPECTION_RESULT,
  INSPECTION_STATUS,
  INSPECTION_TYPE_LABELS,
  REJECT_DISPOSITION_LABELS,
} from "@/features/inspections/schema";
import type { Column } from "@/lib/audit";
import { formatDate, formatDecimal } from "@/lib/format";
import { formatPercent, percentOf } from "@/lib/money";

export const passedQuantity = (row: Pick<InspectionDetail, "quantity" | "defectQuantity">) =>
  row.quantity.sub(row.defectQuantity);

/** 検査数に対する不合格数の割合 */
export const defectRateText = (row: Pick<InspectionDetail, "quantity" | "defectQuantity">) =>
  formatPercent(percentOf(row.defectQuantity, row.quantity));

export const standardText = (row: Pick<InspectionDetail, "standard">) =>
  row.standard ? `第${row.standard.revision}版` : "";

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
    (row) => row.defects.map((line) => `${line.defectCategory.name} ${formatDecimal(line.quantity)}`).join("、"),
  ],
  ["判定", (row) => INSPECTION_RESULT[row.result].label],
  ["在庫から除く数", (row) => (row.type === "RECEIVING" ? row.rejectedQuantity.toString() : ""), "number"],
  ["不合格品の扱い", (row) => (row.disposition ? REJECT_DISPOSITION_LABELS[row.disposition] : "")],
  ["合格とする不良率(%)", (row) => row.allowedDefectRate.toString(), "number"],
  ["検査基準", standardText],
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
        limitsText(line) && `規格 ${limitsText(line)}`,
        line.measuredValue && `測定値 ${line.measuredValue}${line.unit}`,
        line.isPassed ? "合格" : "不合格",
      ]
        .filter(Boolean)
        .join(" / "),
    ]),
  );

export const measurementTarget = ({ inspection }: MeasurementHistoryRow) =>
  [
    inspection.productionOrder?.number ?? inspection.goodsReceiptLine?.goodsReceipt.number,
    inspection.operation?.process.name,
  ]
    .filter(Boolean)
    .join(" ");

export const MEASUREMENT_COLUMNS: readonly Column<MeasurementHistoryRow>[] = [
  ["検査日", (row) => formatDate(row.inspection.inspectionDate)],
  ["検査番号", (row) => row.inspection.number],
  ["種類", (row) => INSPECTION_TYPE_LABELS[row.inspection.type]],
  ["品目コード", (row) => row.inspection.item.code],
  ["品名", (row) => row.inspection.item.name],
  ["対象", measurementTarget],
  ["検査項目", (row) => row.name],
  ["測定の方法", (row) => row.method],
  ["合格の基準", (row) => row.criteria],
  ["下限", (row) => row.lowerLimit?.toString() ?? "", "number"],
  ["上限", (row) => row.upperLimit?.toString() ?? "", "number"],
  ["測定値", (row) => row.measuredValue?.toString() ?? "", "number"],
  ["単位", (row) => row.unit],
  ["判定", (row) => (row.isPassed ? "合格" : "不合格")],
  ["検査した人", (row) => row.inspection.inspector.name],
  ["検査基準", (row) => (row.inspection.standard ? `第${row.inspection.standard.revision}版` : "")],
  ["備考", (row) => row.notes],
  ["検査の状態", (row) => INSPECTION_STATUS[row.inspection.status].label],
];
