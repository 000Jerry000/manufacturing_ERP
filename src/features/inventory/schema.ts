import { z } from "zod";
import type { StockMovementType } from "@/generated/prisma/enums";
import {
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

export const adjustStockSchema = z.object({
  itemId: z.uuid(),
  warehouseId: requiredId("倉庫"),
  direction: z.enum(["OUT", "IN"], "増減を選択してください"),
  quantity,
  movedOn: requiredDate("日付"),
  reason,
});

export const transferStockSchema = z
  .object({
    itemId: z.uuid(),
    fromWarehouseId: requiredId("移動元の倉庫"),
    toWarehouseId: requiredId("移動先の倉庫"),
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
  status: listParams.choice(["ALL", "STOCKED", "SHORT"], "ALL"),
  sort: listParams.choice(["code", "onHand", "available", "value"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type InventoryListParams = z.output<typeof inventoryListSchema>;

const movementTypes = Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[];

export const movementListSchema = z.object({
  q: listParams.text,
  type: listParams.choice(["ALL", ...movementTypes] as ["ALL", ...StockMovementType[]], "ALL"),
  warehouse: listParams.id,
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["movedOn"], "movedOn"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type MovementListParams = z.output<typeof movementListSchema>;
