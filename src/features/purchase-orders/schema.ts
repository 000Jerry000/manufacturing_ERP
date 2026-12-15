import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { PurchaseOrderStatus, PurchaseOrderType } from "@/generated/prisma/enums";
import { lineFields, linesOf } from "@/lib/document-lines";
import {
  enumOf,
  evenIfUnreadable,
  optionalId,
  optionalText,
  requiredDate,
  requiredId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const PURCHASE_ORDER_STATUS: Record<PurchaseOrderStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "作成中", tone: "neutral" },
  PENDING: { label: "承認待ち", tone: "warning" },
  ORDERED: { label: "発注済", tone: "info" },
  COMPLETED: { label: "入荷完了", tone: "success" },
  CANCELLED: { label: "取消", tone: "danger" },
};

/** 発注済のうち、一部だけ届いたもの。保存する状態は変えず、入荷済の数から判断する */
export const PARTIALLY_RECEIVED = { label: "一部入荷", tone: "info" } as const;

type OrderProgress = { status: PurchaseOrderStatus; lines: { receivedQuantity: { isZero(): boolean } }[] };

export const purchaseOrderProgress = ({ status, lines }: OrderProgress): { label: string; tone: StatusTone } =>
  status === "ORDERED" && lines.some((line) => !line.receivedQuantity.isZero())
    ? PARTIALLY_RECEIVED
    : PURCHASE_ORDER_STATUS[status];

export const PURCHASE_ORDER_TYPE_LABELS: Record<PurchaseOrderType, string> = {
  MATERIAL: "材料・部品",
  SUBCONTRACT: "外注加工",
};

/** 仕入先へ渡す書類の名前。材料や部品の発注と、協力会社への加工の依頼で、別の書類にする */
export const PURCHASE_ORDER_DOCUMENTS: Record<PurchaseOrderType, string> = {
  MATERIAL: "注文書",
  SUBCONTRACT: "加工依頼書",
};

/** 仕入先ごとの端数処理の違いは、仕入先の請求書と照合するときに調整する */
export const PURCHASE_TAX_ROUNDING = "FLOOR";

const line = z
  .object({
    ...lineFields,
    itemId: optionalId,
    /** 外注加工の場合の、対象の工程 */
    operationId: optionalId.default(null),
    /** 購買依頼から作った場合の、元の明細 */
    requestLineId: optionalId.default(null),
    dueDate: requiredDate("納期"),
  })
  .superRefine((value, context) => {
    if (!value.itemId && !value.name) {
      context.addIssue({ code: "custom", path: ["name"], message: "品名を入力するか、材料を選択してください" });
    }
  }, evenIfUnreadable);

export const purchaseOrderSchema = z
  .object({
    type: enumOf(PURCHASE_ORDER_TYPE_LABELS, "区分"),
    supplierId: requiredId("仕入先"),
    orderDate: requiredDate("発注日"),
    /** 材料や部品を、どの製造のために買うか。外注加工では、明細の工程から決まるため使わない */
    productionOrderId: optionalId.default(null),
    deliveryPlace: optionalText(200),
    /** 外注加工で、外注先に渡す材料や図面と、加工の指示 */
    suppliedItems: optionalText(500).default(""),
    workInstructions: optionalText(1000).default(""),
    notes: optionalText(1000),
    internalNotes: optionalText(1000),
    lines: linesOf(line),
  })
  .superRefine((value, context) => {
    value.lines.forEach((row, index) => {
      if (row.dueDate < value.orderDate) {
        context.addIssue({
          code: "custom",
          path: ["lines", index, "dueDate"],
          message: "発注日以降の日付を入力してください",
        });
      }
    });
  }, evenIfUnreadable);

export const updatePurchaseOrderSchema = versionedInput(purchaseOrderSchema);

export const orderOperationSchema = z.object({ operationId: z.uuid() });

export type PurchaseOrderFormValues = z.input<typeof purchaseOrderSchema>;
export type PurchaseOrderInput = z.output<typeof purchaseOrderSchema>;

const statuses = Object.keys(PURCHASE_ORDER_STATUS) as PurchaseOrderStatus[];

export const purchaseOrderListSchema = z.object({
  q: listParams.text,
  supplier: listParams.id,
  status: listParams.choice(
    ["ALL", "LATE", "PARTIAL", ...statuses] as ["ALL", "LATE", "PARTIAL", ...PurchaseOrderStatus[]],
    "ALL",
  ),
  type: listParams.choice(["ALL", "MATERIAL", "SUBCONTRACT"], "ALL"),
  dueFrom: listParams.date,
  dueTo: listParams.date,
  sort: listParams.choice(["number", "orderDate", "subtotal"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type PurchaseOrderListParams = z.output<typeof purchaseOrderListSchema>;
