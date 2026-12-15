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
  return { ...fields, isOutsourced, supplierId: isOutsourced ? fields.supplierId : null, quoteRate: isOutsourced ? "0" : fields.quoteRate };
}

/**
 * 社内と外注を切り替えると、工程順序の時間や外注単価が合わなくなり、計画中の工程も負荷から外れる。
 * 使用中の工程順序と、終わっていない指示書で使っていないときだけ切り替えられる。
 */
async function assertTypeChangeable(tx: Prisma.TransactionClient, id: string) {
  const routing = await tx.routingStep.findFirst({
    where: { processId: id, routing: { isCurrent: true } },
    select: { routing: { select: { product: { select: { item: { select: { code: true, name: true } } } } } } },
  });
  const operation = await tx.productionOrderOperation.findFirst({
    where: { processId: id, productionOrder: { status: { in: ["PLANNED", "RELEASED", "IN_PROGRESS", "INSPECTION"] } } },
    select: { productionOrder: { select: { number: true } } },
  });
  if (!routing && !operation) return;
  const usage = routing
    ? `製品「${routing.routing.product.item.code} ${routing.routing.product.item.name}」の工程順序`
    : `指示書「${operation!.productionOrder.number}」`;
  const message = `${usage}などで使っているため、社内と外注を切り替えられません。新しい工程を登録し、製品の工程順序を変更してください。`;
  throw new BusinessError(message, { type: message });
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
    if (before.isOutsourced !== (input.type === "OUTSOURCED")) await assertTypeChangeable(tx, id);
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
