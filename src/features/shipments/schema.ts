import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import { automaticId, optionalDecimal, optionalText, requiredDate, requiredId, versionNumber, versionedId } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

const line = z.object({
  salesOrderLineId: z.uuid(),
  /** 出荷するロット。指定しないと、この受注のために製造したもの、製造日の古いものの順に使う */
  lotId: automaticId,
  /** 空欄は、今回は出荷しないことを表す */
  quantity: optionalDecimal({ label: "出荷数", integerDigits: 11, scale: 3 }).transform((value) => value ?? "0"),
});

export const shipmentSchema = z
  .object({
    salesOrderId: z.uuid(),
    orderVersion: versionNumber,
    warehouseId: requiredId("出荷元の倉庫"),
    shippedOn: requiredDate("出荷日"),
    deliveryPlace: optionalText(200),
    carrier: optionalText(50),
    trackingNumber: optionalText(50),
    notes: optionalText(1000),
    /** ほかの受注のために製造した分を先に出荷する理由。空欄のときは、その分には手を付けない */
    reservedReason: optionalText(200),
    lines: z.array(line).min(1).max(100),
  })
  .refine((value) => value.lines.some((row) => row.quantity !== "0"), {
    path: ["lines"],
    message: "出荷する明細の数を入力してください",
  });

/** 在庫と連動しない受注の、売上の計上 */
export const orderSaleSchema = versionedId.extend({ salesDate: requiredDate("計上日") });

export type ShipmentFormValues = z.input<typeof shipmentSchema>;
export type ShipmentInput = z.output<typeof shipmentSchema>;

export const SHIPMENT_STATUS = {
  SHIPPED: { label: "出荷済", tone: "success" },
  WAITING: { label: "検収待ち", tone: "warning" },
  ACCEPTED: { label: "検収済", tone: "success" },
  CANCELLED: { label: "取消", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type ShipmentStatus = keyof typeof SHIPMENT_STATUS;

/** 出荷の状態は、取消と検収の記録から決まる */
export function shipmentStatusOf(row: {
  cancelledAt: Date | null;
  recognition: "SHIPMENT" | "ACCEPTANCE";
  acceptedOn: Date | null;
}): ShipmentStatus {
  if (row.cancelledAt) return "CANCELLED";
  if (row.recognition === "SHIPMENT") return "SHIPPED";
  return row.acceptedOn ? "ACCEPTED" : "WAITING";
}

const statuses = Object.keys(SHIPMENT_STATUS) as ShipmentStatus[];

export const shipmentListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...ShipmentStatus[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "shippedOn"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type ShipmentListParams = z.output<typeof shipmentListSchema>;
