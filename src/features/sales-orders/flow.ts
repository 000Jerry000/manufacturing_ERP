import { producedPercent, shipmentProgress } from "@/features/sales-orders/progress";
import type { SalesOrderDetail } from "@/features/sales-orders/queries";
import { progressPercent } from "@/lib/line-progress";
import { type DecimalInput, toDecimal } from "@/lib/money";

/** 見積から入金までの、どこまで進んでいるか。各部門の伝票から求めるため、状態を別に持たない */

export type FlowState = "done" | "active" | "waiting" | "skipped";
export type FlowStep = { label: string; state: FlowState; note: string };

type FlowOrder = Pick<SalesOrderDetail, "status" | "linksInventory" | "quotation" | "closeReason" | "lines" | "shipments">;

/** 取り消していない売上と、請求、入金 */
export type FlowSale = {
  invoices: { invoice: { paidAmount: DecimalInput; totalAmount: DecimalInput } }[];
};

export function orderFlow(order: FlowOrder, sales: FlowSale[] | null): FlowStep[] {
  const isConfirmed = order.status === "CONFIRMED" || order.status === "COMPLETED";
  const produced = producedPercent(order.lines);
  const hasPlan = order.lines.some((line) => line.productionOrders.length > 0);
  const isShipped = order.status === "COMPLETED";
  const shipped = progressPercent(shipmentProgress(order.lines));
  // 在庫と連動しない受注では、出荷を登録せず、完成した分をそのまま売上にする
  const usesShipment = order.linksInventory !== false;
  const production = usesShipment ? "生産" : "製造";
  const steps: FlowStep[] = [
    order.quotation
      ? { label: "見積", state: "done", note: order.quotation.number }
      : { label: "見積", state: "skipped", note: "見積なし" },
    isConfirmed
      ? { label: "受注", state: "done", note: "確定済" }
      : { label: "受注", state: "active", note: order.status === "PENDING" ? "承認待ち" : "未確定" },
    produced === null
      ? { label: production, state: "skipped", note: "在庫から出荷" }
      : produced >= 100 || isShipped
        ? { label: production, state: "done", note: !hasPlan ? "在庫から出荷" : produced >= 100 ? "完成" : `${produced}%で打ち切り` }
        : {
            label: production,
            state: hasPlan ? "active" : "waiting",
            note: hasPlan ? `${produced}% 完成` : usesShipment ? "未手配" : "指示書なし",
          },
  ];
  if (usesShipment) {
    steps.push(
      isShipped
        ? { label: "出荷", state: "done", note: order.closeReason ? `${shipped}%で打ち切り` : "すべて出荷" }
        : { label: "出荷", state: shipped > 0 ? "active" : "waiting", note: shipped > 0 ? `${shipped}% 出荷` : "未出荷" },
    );
  }
  if (!sales) return steps;

  const shipments = order.shipments.filter((row) => !row.cancelledAt);
  const accepting = shipments.filter((row) => row.recognition === "ACCEPTANCE" && !row.acceptedOn).length;
  const isRecognized = isShipped && accepting === 0;
  const billed = sales.filter((row) => row.invoices.length > 0);
  const invoices = billed.flatMap((row) => row.invoices.map(({ invoice }) => invoice));
  const paid = invoices.filter((row) => toDecimal(row.paidAmount).gte(toDecimal(row.totalAmount)));
  const isBilled = isRecognized && billed.length === sales.length;
  const stateOf = (isDone: boolean, count: number): FlowState => (isDone ? "done" : count > 0 ? "active" : "waiting");
  return [
    ...steps,
    {
      label: "売上",
      state: stateOf(isRecognized, sales.length || accepting),
      note: accepting > 0 ? `検収待ち ${accepting}件` : sales.length > 0 ? `${sales.length}件 計上` : "未計上",
    },
    {
      label: "請求",
      state: stateOf(isBilled, billed.length),
      note: sales.length > 0 ? `${billed.length} / ${sales.length}件 請求` : "未請求",
    },
    {
      label: "入金",
      state: stateOf(
        isBilled && paid.length === invoices.length,
        invoices.filter((row) => !toDecimal(row.paidAmount).isZero()).length,
      ),
      note: invoices.length > 0 && paid.length === invoices.length ? "入金済" : invoices.length > 0 ? "入金待ち" : "未入金",
    },
  ];
}
