import "server-only";
import { INITIAL_DATE } from "@/features/cost-rates/schema";
import { processColumns } from "@/features/processes/columns";
import { processInclude } from "@/features/processes/queries";
import type { CreateProcessInput, ProcessInput } from "@/features/processes/schema";
import type { Prisma } from "@/generated/prisma/client";
import { describe, diffDescriptions } from "@/lib/audit";
import { fromIsoDate } from "@/lib/format";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { defineLifecycle, rethrowDuplicateCode } from "@/server/masters";
import { nextMasterCode } from "@/server/numbering";

const COLUMNS = processColumns(true);

async function toData(tx: Prisma.TransactionClient, { type, ...fields }: ProcessInput) {
  const isOutsourced = type === "OUTSOURCED";
  if (isOutsourced && fields.supplierId) {
    const supplier = await tx.supplier.findUnique({ where: { id: fields.supplierId } });
    if (!supplier?.isActive) {
      const message = "取引中の仕入先を選択してください。";
      throw new BusinessError(message, { supplierId: message });
    }
  }
  return { ...fields, isOutsourced, supplierId: isOutsourced ? fields.supplierId : null };
}

export async function createProcess(
  context: ServiceContext,
  { code: inputCode, laborRate, overheadRate, ...input }: CreateProcessInput,
) {
  return db
    .$transaction(async (tx) => {
      const code =
        inputCode ||
        (await nextMasterCode(tx, {
          key: "process",
          prefix: "OP",
          digits: 3,
          isTaken: async (value) => (await tx.process.count({ where: { code: value } })) > 0,
        }));
      const row = await tx.process.create({
        data: {
          ...(await toData(tx, input)),
          code,
          rates: {
            create: {
              effectiveFrom: fromIsoDate(INITIAL_DATE),
              laborRate,
              overheadRate,
              notes: "最初の単価",
              createdById: context.actor?.id,
              createdAt: context.now,
            },
          },
        },
        include: processInclude(),
      });
      await writeAudit(tx, context, {
        action: "CREATE",
        entityType: "process",
        entityId: row.id,
        entityLabel: `${row.code} ${row.name}`,
        summary: `工程「${row.code} ${row.name}」を登録しました`,
        changes: diffDescriptions({}, describe(COLUMNS, row)),
      });
      return { id: row.id, code: row.code };
    })
    .catch(rethrowDuplicateCode);
}

export async function updateProcess(
  context: ServiceContext,
  id: string,
  version: number,
  input: ProcessInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "processes", id, version);
    const before = await tx.process.findUniqueOrThrow({ where: { id }, include: processInclude() });
    const after = await tx.process.update({
      where: { id },
      data: { ...(await toData(tx, input)), version: { increment: 1 } },
      include: processInclude(),
    });
    const changes = diffDescriptions(describe(COLUMNS, before), describe(COLUMNS, after));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "process",
      entityId: id,
      entityLabel: `${after.code} ${after.name}`,
      summary: `工程「${after.code} ${after.name}」を変更しました`,
      changes,
    });
  });
}

export const processLifecycle = defineLifecycle({
  table: "processes",
  entityType: "process",
  noun: "工程",
  statusLabels: { active: "使用中", inactive: "使用停止" },
  find: (tx, id) => tx.process.findUnique({ where: { id }, include: processInclude() }),
  describe: (row) => describe(COLUMNS, row),
  setActive: (tx, id, isActive) =>
    tx.process.update({ where: { id }, data: { isActive, version: { increment: 1 } } }),
  remove: (tx, id) => tx.process.delete({ where: { id } }),
});
