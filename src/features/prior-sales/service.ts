import "server-only";
import { PRIOR_SALE_AUDIT_COLUMNS, monthOfSale } from "@/features/prior-sales/columns";
import { lastPriorMonth } from "@/features/prior-sales/queries";
import type { PriorSaleInput, UpdatePriorSaleInput } from "@/features/prior-sales/schema";
import { type AuditChanges, describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { businessToday, fromIsoDate } from "@/lib/format";
import { monthLabel } from "@/lib/work-calendar";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { type DbClient, db, isUniqueViolation } from "@/server/db";
import { lockRow } from "@/server/locks";

/** 原価も一緒に登録するため、売上の登録に加えて、原価を見る権限が必要 */
export const canEditPriorSales = (permissions: ReadonlySet<string>) =>
  permissions.has("sales.edit") && permissions.has("costs.view");

function assertEditor(context: ServiceContext) {
  if (context.actor && !canEditPriorSales(context.actor.permissions)) {
    throw new BusinessError("導入前の売上を登録するには、売上の登録と製造原価の参照の権限が必要です。");
  }
}

function assertCost({ amount, cost }: { amount: string; cost: string }) {
  if (amount !== "0" || cost === "0") return;
  const message = "売上高が0円の月には、売上原価を登録できません。";
  throw new BusinessError(message, { cost: message });
}

const audit = (
  tx: DbClient,
  context: ServiceContext,
  action: "CREATE" | "UPDATE" | "DELETE",
  row: { id: string; month: Date },
  changes: AuditChanges,
) => {
  const verb = { CREATE: "登録", UPDATE: "変更", DELETE: "削除" }[action];
  return writeAudit(tx, context, {
    action,
    entityType: "priorSale",
    entityId: row.id,
    entityLabel: monthOfSale(row),
    summary: `${monthOfSale(row)}の、導入前の売上を${verb}しました`,
    changes,
  });
};

export async function createPriorSale(context: ServiceContext, { month, ...input }: PriorSaleInput) {
  assertEditor(context);
  assertCost(input);
  await db
    .$transaction(async (tx) => {
      const last = await lastPriorMonth(tx, businessToday(nowOf(context)));
      if (month > last) {
        const message = `${monthLabel(last)}までの月を入力してください。それよりあとの売上は、出荷や検収から計上します。`;
        throw new BusinessError(message, { month: message });
      }
      const row = await tx.priorSale.create({
        data: {
          ...input,
          month: fromIsoDate(`${month}-01`),
          createdById: context.actor?.id,
          createdAt: context.now,
        },
      });
      await audit(tx, context, "CREATE", row, diffDescriptions({}, describe(PRIOR_SALE_AUDIT_COLUMNS, row)));
    })
    .catch((error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
      const message = "この月は既に登録しています。一覧から変更してください。";
      throw new BusinessError(message, { month: message });
    });
}

export async function updatePriorSale(context: ServiceContext, { id, version, ...input }: UpdatePriorSaleInput) {
  assertEditor(context);
  assertCost(input);
  await db.$transaction(async (tx) => {
    await lockRow(tx, "prior_sales", id, version);
    const before = await tx.priorSale.findUniqueOrThrow({ where: { id } });
    const after = await tx.priorSale.update({ where: { id }, data: { ...input, version: { increment: 1 } } });
    const changes = diffDescriptions(
      describe(PRIOR_SALE_AUDIT_COLUMNS, before),
      describe(PRIOR_SALE_AUDIT_COLUMNS, after),
    );
    if (Object.keys(changes).length > 0) await audit(tx, context, "UPDATE", after, changes);
  });
}

export async function removePriorSale(context: ServiceContext, { id, version }: { id: string; version: number }) {
  assertEditor(context);
  await db.$transaction(async (tx) => {
    await lockRow(tx, "prior_sales", id, version);
    const row = await tx.priorSale.delete({ where: { id } });
    await audit(tx, context, "DELETE", row, removedDescription(describe(PRIOR_SALE_AUDIT_COLUMNS, row)));
  });
}
