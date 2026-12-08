import "server-only";
import { WAREHOUSE_COLUMNS } from "@/features/inventory/columns";
import type {
  AdjustStockInput,
  CreateWarehouseInput,
  TransferStockInput,
  WarehouseInput,
} from "@/features/inventory/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { ItemType } from "@/generated/prisma/enums";
import { describe, diffDescriptions } from "@/lib/audit";
import { businessToday } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { defineLifecycle, rethrowDuplicateCode } from "@/server/masters";
import { nextMasterCode } from "@/server/numbering";
import { postMovements } from "@/server/stock";

function assertNotFuture(context: ServiceContext, movedOn: string) {
  if (movedOn > businessToday(nowOf(context))) {
    const message = "今日までの日付を入力してください。";
    throw new BusinessError(message, { movedOn: message });
  }
}

async function findActiveWarehouse(tx: Prisma.TransactionClient, id: string, field: string) {
  const warehouse = await tx.warehouse.findUnique({ where: { id } });
  if (!warehouse?.isActive) {
    const message = "使用中の倉庫を選択してください。";
    throw new BusinessError(message, { [field]: message });
  }
  return warehouse;
}

async function findItem(tx: Prisma.TransactionClient, id: string) {
  const item = await tx.item.findUnique({ where: { id } });
  if (!item) throw new BusinessError("対象の品目が見つかりません。");
  return item;
}

/** 廃棄や社内使用、記録もれなどで、在庫数を手作業で直す */
export async function adjustStock(context: ServiceContext, input: AdjustStockInput) {
  assertNotFuture(context, input.movedOn);
  await db.$transaction(async (tx) => {
    const item = await findItem(tx, input.itemId);
    const warehouse = await findActiveWarehouse(tx, input.warehouseId, "warehouseId");
    const quantity = toDecimal(input.quantity);
    await postMovements(tx, context, [
      {
        type: "ADJUSTMENT",
        itemId: item.id,
        warehouseId: warehouse.id,
        movedOn: input.movedOn,
        quantity: input.direction === "OUT" ? quantity.neg() : quantity,
        lotId: input.lotId,
        newLot: { notes: input.reason },
        reason: input.reason,
      },
    ]);
    const label = `${item.code} ${item.name}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "stock",
      entityId: item.id,
      entityLabel: label,
      summary: `「${label}」の在庫を調整しました`,
      changes: {
        調整: {
          before: "",
          after: `${warehouse.name} ${input.direction === "OUT" ? "-" : "+"}${input.quantity}${item.unit}`,
        },
        理由: { before: "", after: input.reason },
      },
    });
  });
}

export async function transferStock(context: ServiceContext, input: TransferStockInput) {
  assertNotFuture(context, input.movedOn);
  await db.$transaction(async (tx) => {
    const item = await findItem(tx, input.itemId);
    const from = await findActiveWarehouse(tx, input.fromWarehouseId, "fromWarehouseId");
    const to = await findActiveWarehouse(tx, input.toWarehouseId, "toWarehouseId");
    const quantity = toDecimal(input.quantity);
    const reason = `${from.name} → ${to.name} ${input.reason}`;
    const common = { type: "TRANSFER", itemId: item.id, movedOn: input.movedOn, reason } as const;
    // 製品は、移動元から出したロットのまま移動先に入れる
    const issued = await postMovements(tx, context, [
      { ...common, lotId: input.lotId, warehouseId: from.id, quantity: quantity.neg() },
    ]);
    await postMovements(
      tx,
      context,
      issued.map((row) => ({
        ...common,
        lotId: row.lotId ?? undefined,
        warehouseId: to.id,
        quantity: row.quantity.neg(),
      })),
    );
    const label = `${item.code} ${item.name}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "stock",
      entityId: item.id,
      entityLabel: label,
      summary: `「${label}」を${from.name}から${to.name}へ移動しました`,
      changes: {
        数量: { before: "", after: `${input.quantity}${item.unit}` },
        理由: { before: "", after: input.reason },
      },
    });
  });
}

// ---- 倉庫 ----

/** 初期値にできる倉庫は品目の種類ごとに 1 つなので、ほかの倉庫の指定を外す */
async function releaseDefault(tx: Prisma.TransactionClient, defaultItemType: ItemType | null, exceptId?: string) {
  if (!defaultItemType) return;
  await tx.warehouse.updateMany({
    where: { defaultItemType, id: { not: exceptId } },
    data: { defaultItemType: null, version: { increment: 1 } },
  });
}

export async function createWarehouse(context: ServiceContext, { code: inputCode, ...input }: CreateWarehouseInput) {
  return db
    .$transaction(async (tx) => {
      const code =
        inputCode ||
        (await nextMasterCode(tx, {
          key: "warehouse",
          prefix: "W",
          digits: 2,
          isTaken: async (value) => (await tx.warehouse.count({ where: { code: value } })) > 0,
        }));
      await releaseDefault(tx, input.defaultItemType);
      const row = await tx.warehouse.create({ data: { ...input, code } });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "warehouse",
        entityId: row.id,
        entityLabel: `${row.code} ${row.name}`,
        summary: `倉庫「${row.code} ${row.name}」を登録しました`,
        changes: diffDescriptions({}, describe(WAREHOUSE_COLUMNS, row)),
      });
      return { id: row.id, code: row.code };
    })
    .catch(rethrowDuplicateCode);
}

export async function updateWarehouse(
  context: ServiceContext,
  id: string,
  version: number,
  input: WarehouseInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "warehouses", id, version);
    const before = await tx.warehouse.findUniqueOrThrow({ where: { id } });
    await releaseDefault(tx, input.defaultItemType, id);
    const after = await tx.warehouse.update({ where: { id }, data: { ...input, version: { increment: 1 } } });
    const changes = diffDescriptions(describe(WAREHOUSE_COLUMNS, before), describe(WAREHOUSE_COLUMNS, after));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "warehouse",
      entityId: id,
      entityLabel: `${after.code} ${after.name}`,
      summary: `倉庫「${after.code} ${after.name}」を変更しました`,
      changes,
    });
  });
}

export const warehouseLifecycle = defineLifecycle({
  table: "warehouses",
  entityType: "warehouse",
  noun: "倉庫",
  statusLabels: { active: "使用中", inactive: "使用停止" },
  find: (tx, id) => tx.warehouse.findUnique({ where: { id } }),
  describe: (row) => describe(WAREHOUSE_COLUMNS, row),
  setActive: async (tx, id, isActive) => {
    if (!isActive) {
      const stocked = await tx.stockBalance.count({ where: { warehouseId: id, quantity: { gt: 0 } } });
      if (stocked > 0) {
        throw new BusinessError("在庫が残っている倉庫は使用停止にできません。先にほかの倉庫へ移動してください。");
      }
      if ((await tx.warehouse.count({ where: { isActive: true, id: { not: id } } })) === 0) {
        throw new BusinessError("使用できる倉庫がなくなるため、使用停止にできません。");
      }
    }
    return tx.warehouse.update({ where: { id }, data: { isActive, version: { increment: 1 } } });
  },
  remove: (tx, id) => tx.warehouse.delete({ where: { id } }),
});
