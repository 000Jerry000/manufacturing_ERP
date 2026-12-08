import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { AuditEntityType } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db, isForeignKeyViolation, isUniqueViolation } from "@/server/db";
import { type LockableTable, lockRow } from "@/server/locks";

/** コードの重複を、入力項目のエラーとして返す */
export function rethrowDuplicateCode(error: unknown): never {
  if (isUniqueViolation(error)) {
    const message = "このコードは既に使われています。";
    throw new BusinessError(message, { code: message });
  }
  throw error;
}

type LifecycleOptions = {
  table: LockableTable;
  entityType: AuditEntityType;
  /** 画面での呼び名(得意先、製品など) */
  noun: string;
  statusLabels: { active: string; inactive: string };
  find: (
    tx: Prisma.TransactionClient,
    id: string,
  ) => Promise<{ code: string; name: string; isActive: boolean } | null>;
  setActive: (tx: Prisma.TransactionClient, id: string, isActive: boolean) => Promise<unknown>;
  remove: (tx: Prisma.TransactionClient, id: string) => Promise<unknown>;
};

/** 停止・再開・削除は、どのマスタでも同じ規則で扱う */
export function defineLifecycle(options: LifecycleOptions) {
  const { table, entityType, noun, statusLabels } = options;
  const statusOf = (isActive: boolean) => (isActive ? statusLabels.active : statusLabels.inactive);

  async function load(tx: Prisma.TransactionClient, id: string) {
    await lockRow(tx, table, id);
    const row = await options.find(tx, id);
    if (!row) throw new BusinessError(`対象の${noun}が見つかりません。`);
    return { ...row, label: `${row.code} ${row.name}`.trim() };
  }

  return {
    async setActive(context: ServiceContext, id: string, isActive: boolean) {
      await db.$transaction(async (tx) => {
        const row = await load(tx, id);
        if (row.isActive === isActive) return;
        await options.setActive(tx, id, isActive);
        await writeAudit(tx, context, {
          action: "STATUS_CHANGE",
          entityType,
          entityId: id,
          entityLabel: row.label,
          summary: `${noun}「${row.label}」を「${statusOf(isActive)}」にしました`,
          changes: { 状態: { before: statusOf(row.isActive), after: statusOf(isActive) } },
        });
      });
    },

    async remove(context: ServiceContext, id: string) {
      try {
        await db.$transaction(async (tx) => {
          const row = await load(tx, id);
          await options.remove(tx, id);
          await writeAudit(tx, context, {
            action: "DELETE",
            entityType,
            entityId: id,
            entityLabel: row.label,
            summary: `${noun}「${row.label}」を削除しました`,
          });
        });
      } catch (error) {
        if (isForeignKeyViolation(error)) {
          throw new BusinessError(
            `この${noun}はほかのデータで使われているため、削除できません。使わなくなった場合は「${statusLabels.inactive}」にしてください。`,
          );
        }
        throw error;
      }
    },
  };
}
