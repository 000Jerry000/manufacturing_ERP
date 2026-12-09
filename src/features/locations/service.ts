import "server-only";
import type { CreateLocationInput, SetItemLocationInput, UpdateLocationInput } from "@/features/locations/schema";
import { diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db, isUniqueViolation } from "@/server/db";
import { lockRow } from "@/server/locks";
import { defineLifecycle } from "@/server/masters";

const describeLocation = (row: { code: string; name: string }) => ({ 棚番: row.code, 説明: row.name });

function rethrowDuplicate(error: unknown): never {
  if (isUniqueViolation(error)) {
    const message = "この棚番は、同じ倉庫で既に使われています。";
    throw new BusinessError(message, { code: message });
  }
  throw error;
}

export async function createLocation(context: ServiceContext, input: CreateLocationInput) {
  await db
    .$transaction(async (tx) => {
      const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
      if (!warehouse) throw new BusinessError("対象の倉庫が見つかりません。");
      const row = await tx.storageLocation.create({ data: input });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "storageLocation",
        entityId: row.id,
        entityLabel: `${warehouse.name} ${row.code}`,
        summary: `${warehouse.name}に棚番「${row.code}」を登録しました`,
        changes: diffDescriptions({}, describeLocation(row)),
      });
    })
    .catch(rethrowDuplicate);
}

export async function updateLocation(context: ServiceContext, { id, version, ...input }: UpdateLocationInput) {
  await db
    .$transaction(async (tx) => {
      await lockRow(tx, "storage_locations", id, version);
      const before = await tx.storageLocation.findUniqueOrThrow({ where: { id }, include: { warehouse: true } });
      const after = await tx.storageLocation.update({ where: { id }, data: { ...input, version: { increment: 1 } } });
      const changes = diffDescriptions(describeLocation(before), describeLocation(after));
      if (Object.keys(changes).length === 0) return;
      await writeAudit(tx, context, {
        action: "UPDATE",
        entityType: "storageLocation",
        entityId: id,
        entityLabel: `${before.warehouse.name} ${after.code}`,
        summary: `${before.warehouse.name}の棚番「${after.code}」を変更しました`,
        changes,
      });
    })
    .catch(rethrowDuplicate);
}

export const locationLifecycle = defineLifecycle({
  table: "storage_locations",
  entityType: "storageLocation",
  noun: "棚番",
  statusLabels: { active: "使用中", inactive: "使用停止" },
  find: (tx, id) => tx.storageLocation.findUnique({ where: { id } }),
  describe: describeLocation,
  setActive: async (tx, id, isActive) => {
    if (!isActive && (await tx.itemLocation.count({ where: { locationId: id } })) > 0) {
      throw new BusinessError("品目を割り当てている棚番は使用停止にできません。先に、品目の置き場を変更してください。");
    }
    return tx.storageLocation.update({ where: { id }, data: { isActive, version: { increment: 1 } } });
  },
  remove: (tx, id) => tx.storageLocation.delete({ where: { id } }),
});

export async function setItemLocation(context: ServiceContext, input: SetItemLocationInput) {
  await db.$transaction(async (tx) => {
    const { itemId, warehouseId, locationId } = input;
    // 同じ品目の置き場を同時に変えないようにする
    await lockRow(tx, "items", itemId);
    if (locationId) await lockRow(tx, "storage_locations", locationId);
    const item = await tx.item.findUniqueOrThrow({ where: { id: itemId } });
    const warehouse = await tx.warehouse.findUnique({ where: { id: warehouseId } });
    if (!warehouse) throw new BusinessError("対象の倉庫が見つかりません。");
    const key = { itemId_warehouseId: { itemId, warehouseId } };
    const before = await tx.itemLocation.findUnique({ where: key, include: { location: true } });
    if ((before?.locationId ?? null) === locationId) return;

    const location = locationId ? await tx.storageLocation.findUnique({ where: { id: locationId } }) : null;
    if (locationId && (!location?.isActive || location.warehouseId !== warehouseId)) {
      const message = `${warehouse.name}の使用中の棚番を選択してください。`;
      throw new BusinessError(message, { locationId: message });
    }
    if (!location) await tx.itemLocation.delete({ where: key });
    else {
      await tx.itemLocation.upsert({
        where: key,
        create: { itemId, warehouseId, locationId: location.id },
        update: { locationId: location.id },
      });
    }
    const label = `${item.code} ${item.name}`;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "stock",
      entityId: itemId,
      entityLabel: label,
      summary: `「${label}」の${warehouse.name}での置き場を変更しました`,
      changes: { 棚番: { before: before?.location.code ?? "", after: location?.code ?? "" } },
    });
  });
}
