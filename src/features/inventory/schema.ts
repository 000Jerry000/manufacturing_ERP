import { z } from "zod";
import type { StockMovementType } from "@/generated/prisma/enums";
import {
  automaticId,
  masterCode,
  positiveDecimal,
  requiredDate,
  requiredId,
  requiredText,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  OPENING: "繰越",
  RECEIPT: "入荷",
  PURCHASE_RETURN: "仕入先へ返品",
  ISSUE: "製造へ出庫",
  RETURN: "製造から戻し",
  PRODUCTION: "完成入庫",
  SHIPMENT: "出荷",
  SALES_RETURN: "得意先から返品",
  TRANSFER: "倉庫間移動",
  ADJUSTMENT: "在庫調整",
  STOCKTAKE: "棚卸差異",
};

const quantity = positiveDecimal({ label: "数量", integerDigits: 11, scale: 3 });
const reason = requiredText("理由", 150);
/** 製品のロット。指定しないと、出庫は製造日の古い順、入庫は新しいロットになる */
const lotId = automaticId;

export const adjustStockSchema = z.object({
  itemId: z.uuid(),
  warehouseId: requiredId("倉庫"),
  direction: z.enum(["OUT", "IN"], "増減を選択してください"),
  lotId,
  quantity,
  movedOn: requiredDate("日付"),
  reason,
});

export const transferStockSchema = z
  .object({
    itemId: z.uuid(),
    fromWarehouseId: requiredId("移動元の倉庫"),
    toWarehouseId: requiredId("移動先の倉庫"),
    lotId,
    quantity,
    movedOn: requiredDate("日付"),
    reason,
  })
  .refine((value) => value.fromWarehouseId !== value.toWarehouseId, {
    path: ["toWarehouseId"],
    message: "移動元と異なる倉庫を選択してください",
  });

export type AdjustStockInput = z.output<typeof adjustStockSchema>;
export type TransferStockInput = z.output<typeof transferStockSchema>;

/** この種類の品目を入出庫するときに、最初に選ばれる倉庫にするか */
export const DEFAULT_ITEM_TYPE_LABELS = { NONE: "指定しない", MATERIAL: "材料", PRODUCT: "製品" } as const;

const warehouseFields = z.object({
  name: requiredText("倉庫名", 50),
  defaultItemType: z
    .enum(["NONE", "MATERIAL", "PRODUCT"], "初期値にする品目を選択してください")
    .transform((value) => (value === "NONE" ? null : value)),
});

export const createWarehouseSchema = warehouseFields.extend({ code: masterCode(20) });
export const updateWarehouseSchema = versionedInput(warehouseFields);
export type WarehouseFormValues = z.input<typeof createWarehouseSchema>;
export type CreateWarehouseInput = z.output<typeof createWarehouseSchema>;
export type WarehouseInput = z.output<typeof warehouseFields>;

export const inventoryListSchema = z.object({
  q: listParams.text,
  type: listParams.choice(["ALL", "MATERIAL", "PRODUCT"], "ALL"),
  status: listParams.choice(["ALL", "STOCKED", "EMPTY", "REORDER", "SHORT"], "ALL"),
  sort: listParams.choice(["code", "onHand", "available", "value"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type InventoryListParams = z.output<typeof inventoryListSchema>;

/** 在庫の状況による絞り込み */
export const STOCK_STATUS_LABELS = {
  STOCKED: "在庫あり",
  EMPTY: "在庫なし",
  REORDER: "手配が必要",
  SHORT: "不足",
} as const;

export const materialStockListSchema = z.object({
  q: listParams.text,
  category: listParams.code,
  warehouse: listParams.id,
  status: listParams.choice(["ALL", "STOCKED", "EMPTY", "REORDER", "SHORT"], "ALL"),
  sort: listParams.choice(["code", "onHand", "available", "unitCost", "value"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type MaterialStockListParams = z.output<typeof materialStockListSchema>;

export const productStockListSchema = z.object({
  q: listParams.text,
  category: listParams.code,
  warehouse: listParams.id,
  reserved: listParams.choice(["ALL", "FREE", "RESERVED"], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["code", "producedOn", "lot", "quantity", "value"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ProductStockListParams = z.output<typeof productStockListSchema>;

const movementTypes = Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[];

export const movementListSchema = z.object({
  q: listParams.text,
  type: listParams.choice(["ALL", ...movementTypes] as ["ALL", ...StockMovementType[]], "ALL"),
  itemType: listParams.choice(["ALL", "MATERIAL", "PRODUCT"], "ALL"),
  direction: listParams.choice(["ALL", "IN", "OUT"], "ALL"),
  warehouse: listParams.id,
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["movedOn", "code", "quantity"], "movedOn"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type MovementListParams = z.output<typeof movementListSchema>;
