import "server-only";
import { CUSTOMER_COLUMNS } from "@/features/customers/columns";
import { customerInclude } from "@/features/customers/queries";
import type { CreateCustomerInput, CustomerInput } from "@/features/customers/schema";
import { describe, diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { defineLifecycle, rethrowDuplicateCode } from "@/server/masters";
import { nextMasterCode } from "@/server/numbering";

export async function createCustomer(context: ServiceContext, input: CreateCustomerInput) {
  return db
    .$transaction(async (tx) => {
      const code =
        input.code ||
        (await nextMasterCode(tx, {
          key: "customer",
          prefix: "C",
          digits: 4,
          isTaken: async (value) => (await tx.customer.count({ where: { code: value } })) > 0,
        }));
      const row = await tx.customer.create({ data: { ...input, code }, include: customerInclude });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "customer",
        entityId: row.id,
        entityLabel: `${row.code} ${row.name}`,
        summary: `得意先「${row.code} ${row.name}」を登録しました`,
        changes: diffDescriptions({}, describe(CUSTOMER_COLUMNS, row)),
      });
      return { id: row.id, code: row.code };
    })
    .catch(rethrowDuplicateCode);
}

export async function updateCustomer(
  context: ServiceContext,
  id: string,
  version: number,
  input: CustomerInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "customers", id, version);
    const before = await tx.customer.findUniqueOrThrow({ where: { id }, include: customerInclude });
    const after = await tx.customer.update({
      where: { id },
      data: { ...input, version: { increment: 1 } },
      include: customerInclude,
    });
    const changes = diffDescriptions(
      describe(CUSTOMER_COLUMNS, before),
      describe(CUSTOMER_COLUMNS, after),
    );
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "customer",
      entityId: id,
      entityLabel: `${after.code} ${after.name}`,
      summary: `得意先「${after.code} ${after.name}」を変更しました`,
      changes,
    });
  });
}

export const customerLifecycle = defineLifecycle({
  table: "customers",
  entityType: "customer",
  noun: "得意先",
  statusLabels: { active: "取引中", inactive: "取引停止" },
  find: (tx, id) => tx.customer.findUnique({ where: { id }, include: customerInclude }),
  describe: (row) => describe(CUSTOMER_COLUMNS, row),
  setActive: (tx, id, isActive) =>
    tx.customer.update({ where: { id }, data: { isActive, version: { increment: 1 } } }),
  remove: (tx, id) => tx.customer.delete({ where: { id } }),
});
