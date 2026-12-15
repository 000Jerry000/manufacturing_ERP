import { processingLabel } from "@/features/process-steps/calculation";
import type { SalesOrderStatus } from "@/generated/prisma/enums";
import { progressPercent } from "@/lib/line-progress";
import { Decimal, type DecimalInput, type SalesPrice, salesAmount, sum, toDecimal } from "@/lib/money";

/** 受注した数に対する、完成、出荷、残りの数。一覧、詳細、出力で同じ計算を使う */

type ShippedLine = { quantity: DecimalInput; shippedQuantity: DecimalInput };
type ProducedLine = {
  quantity: DecimalInput;
  fromStock: boolean;
  /** 取り消していない指示書 */
  productionOrders: { completedQuantity: DecimalInput }[];
};

/** まだ出荷していない数。完了(打ち切りを含む)か取消の受注では、残りはない */
export const outstandingOf = (line: ShippedLine, status: SalesOrderStatus): Decimal =>
  status === "COMPLETED" || status === "CANCELLED"
    ? toDecimal(0)
    : toDecimal(line.quantity).sub(toDecimal(line.shippedQuantity));

/** 確定した受注の、まだ出荷していない分の金額(税抜) */
export const backlogAmountOf = (order: { status: SalesOrderStatus; lines: (ShippedLine & SalesPrice)[] }): Decimal =>
  order.status === "CONFIRMED"
    ? sum(order.lines.map((line) => salesAmount(outstandingOf(line, order.status), line)))
    : toDecimal(0);

/** この明細のために製造し、完成した数 */
export const producedOf = (line: Pick<ProducedLine, "productionOrders">): Decimal =>
  sum(line.productionOrders.map((order) => order.completedQuantity));

/**
 * 在庫と連動しない受注で、いま売上にできる数。完成したうちの、まだ計上していない分。
 * 在庫から出荷する明細では、製造を待たないため、残りのすべてとする。
 */
export function saleableOf(line: ShippedLine & ProducedLine): Decimal {
  const quantity = toDecimal(line.quantity);
  const ready = line.fromStock ? quantity : Decimal.min(producedOf(line), quantity);
  return Decimal.max(ready.sub(toDecimal(line.shippedQuantity)), 0);
}

type RoutedLine = {
  fromStock: boolean;
  quotationLine: { processes: { isOutsourced: boolean }[] } | null;
  productionOrders: { operations: { isOutsourced: boolean }[] }[];
};

/**
 * 受注した製品を、社内で作るか、外注に出すか。指示書があればその工程から、なければ見積の工程から決まる。
 * まだ工程の決まっていない明細では null
 */
export function processingOf(line: RoutedLine): string | null {
  if (line.fromStock) return "在庫から出荷";
  const issued = line.productionOrders.flatMap((order) => order.operations);
  return processingLabel(issued.length > 0 ? issued : (line.quotationLine?.processes ?? []));
}

/** line-progress の関数に渡す、出荷の進み具合 */
export const shipmentProgress = <Line extends ShippedLine & { dueDate: Date }>(lines: Line[]) =>
  lines.map((line) => ({ ...line, done: line.shippedQuantity }));

/** 完成の割合(%)。在庫から出荷する明細は含めず、製造する明細がなければ null */
export function producedPercent(lines: ProducedLine[]): number | null {
  const targets = lines.filter((line) => !line.fromStock);
  if (targets.length === 0) return null;
  return progressPercent(
    targets.map((line) => {
      const produced = producedOf(line);
      const quantity = toDecimal(line.quantity);
      // 余分に製造した明細が、ほかの明細の遅れを隠さないようにする
      return { quantity, done: produced.gt(quantity) ? quantity : produced };
    }),
  );
}
