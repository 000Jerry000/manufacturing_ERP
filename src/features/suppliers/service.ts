import "server-only";
import { SUPPLIER_COLUMNS } from "@/features/suppliers/columns";
import type { CreateSupplierInput, SupplierInput } from "@/features/suppliers/schema";
import { describe, diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { defineLifecycle, rethrowDuplicateCode } from "@/server/masters";
import { nextMasterCode } from "@/server/numbering";

export async function createSupplier(context: ServiceContext, input: CreateSupplierInput) {
  return db
    .$transaction(async (tx) => {
      const code =
        input.code ||
        (await nextMasterCode(tx, {
          key: "supplier",
          prefix: "S",
          digits: 4,
          isTaken: async (value) => (await tx.supplier.count({ where: { code: value } })) > 0,
        }));
      const row = await tx.supplier.create({ data: { ...input, code } });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "supplier",
        entityId: row.id,
        entityLabel: `${row.code} ${row.name}`,
        summary: `仕入先「${row.code} ${row.name}」を登録しました`,
        changes: diffDescriptions({}, describe(SUPPLIER_COLUMNS, row)),
      });
      return { id: row.id, code: row.code };
    })
    .catch(rethrowDuplicateCode);
}

export async function updateSupplier(
  context: ServiceContext,
  id: string,
  version: number,
  input: SupplierInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "suppliers", id, version);
    const before = await tx.supplier.findUniqueOrThrow({ where: { id } });
    const after = await tx.supplier.update({
      where: { id },
      data: { ...input, version: { increment: 1 } },
    });
    const changes = diffDescriptions(
      describe(SUPPLIER_COLUMNS, before),
      describe(SUPPLIER_COLUMNS, after),
    );
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "supplier",
      entityId: id,
      entityLabel: `${after.code} ${after.name}`,
      summary: `仕入先「${after.code} ${after.name}」を変更しました`,
      changes,
    });
  });
}

export const supplierLifecycle = defineLifecycle({
  table: "suppliers",
  entityType: "supplier",
  noun: "仕入先",
  statusLabels: { active: "取引中", inactive: "取引停止" },
  find: (tx, id) => tx.supplier.findUnique({ where: { id } }),
  describe: (row) => describe(SUPPLIER_COLUMNS, row),
  setActive: (tx, id, isActive) =>
    tx.supplier.update({ where: { id }, data: { isActive, version: { increment: 1 } } }),
  remove: (tx, id) => tx.supplier.delete({ where: { id } }),
});
