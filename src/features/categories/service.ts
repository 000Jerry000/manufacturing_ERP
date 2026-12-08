import "server-only";
import type { CategoryInput, CreateCategoryInput } from "@/features/categories/schema";
import type { Prisma } from "@/generated/prisma/client";
import { type AuditEntityType, type Column, describe, diffDescriptions } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { type LockableTable, lockRow } from "@/server/locks";
import { defineLifecycle, rethrowDuplicateCode } from "@/server/masters";

type Tx = Prisma.TransactionClient;
type CategoryRow = { id: string; code: string; name: string; sortOrder: number; isActive: boolean };

export const CATEGORY_COLUMNS: readonly Column<CategoryRow>[] = [
  ["コード", (row) => row.code],
  ["名前", (row) => row.name],
  ["表示順", (row) => String(row.sortOrder), "number"],
  ["状態", (row) => (row.isActive ? "使用中" : "使用停止")],
];

type CategoryOptions = {
  table: LockableTable;
  entityType: AuditEntityType;
  noun: string;
  find: (tx: Tx, where: { id: string } | { name: string }) => Promise<CategoryRow | null>;
  create: (tx: Tx, data: CreateCategoryInput) => Promise<CategoryRow>;
  update: (
    tx: Tx,
    id: string,
    data: Partial<CategoryInput> & { isActive?: boolean; version: { increment: number } },
  ) => Promise<CategoryRow>;
  remove: (tx: Tx, id: string) => Promise<unknown>;
};

/** 製品・材料・不良で表は分かれているが、登録・変更・停止・削除の規則は同じ */
function defineCategory(options: CategoryOptions) {
  const { table, entityType, noun } = options;

  async function assertUniqueName(tx: Tx, name: string, id?: string) {
    const existing = await options.find(tx, { name });
    if (!existing || existing.id === id) return;
    const message = "この名前は既に使われています。";
    throw new BusinessError(message, { name: message });
  }

  return {
    async create(context: ServiceContext, input: CreateCategoryInput) {
      return db
        .$transaction(async (tx) => {
          await assertUniqueName(tx, input.name);
          const row = await options.create(tx, input);
          await writeAudit(tx, context, {
            action: "CREATE",
            entityType,
            entityId: row.id,
            entityLabel: `${row.code} ${row.name}`,
            summary: `${noun}「${row.code} ${row.name}」を登録しました`,
            changes: diffDescriptions({}, describe(CATEGORY_COLUMNS, row)),
          });
          return { id: row.id, code: row.code };
        })
        .catch(rethrowDuplicateCode);
    },

    async update(context: ServiceContext, id: string, version: number, input: CategoryInput) {
      await db.$transaction(async (tx) => {
        await lockRow(tx, table, id, version);
        const before = (await options.find(tx, { id }))!;
        await assertUniqueName(tx, input.name, id);
        const after = await options.update(tx, id, { ...input, version: { increment: 1 } });
        const changes = diffDescriptions(describe(CATEGORY_COLUMNS, before), describe(CATEGORY_COLUMNS, after));
        if (Object.keys(changes).length === 0) return;
        await writeAudit(tx, context, {
          action: "UPDATE",
          entityType,
          entityId: id,
          entityLabel: `${after.code} ${after.name}`,
          summary: `${noun}「${after.code} ${after.name}」を変更しました`,
          changes,
        });
      });
    },

    ...defineLifecycle({
      table,
      entityType,
      noun,
      statusLabels: { active: "使用中", inactive: "使用停止" },
      find: (tx, id) => options.find(tx, { id }),
      describe: (row) => describe(CATEGORY_COLUMNS, row),
      setActive: (tx, id, isActive) => options.update(tx, id, { isActive, version: { increment: 1 } }),
      remove: options.remove,
    }),
  };
}

export const productCategories = defineCategory({
  table: "product_categories",
  entityType: "productCategory",
  noun: "製品の区分",
  find: (tx, where) => tx.productCategory.findFirst({ where }),
  create: (tx, data) => tx.productCategory.create({ data }),
  update: (tx, id, data) => tx.productCategory.update({ where: { id }, data }),
  remove: (tx, id) => tx.productCategory.delete({ where: { id } }),
});

export const materialCategories = defineCategory({
  table: "material_categories",
  entityType: "materialCategory",
  noun: "材料の区分",
  find: (tx, where) => tx.materialCategory.findFirst({ where }),
  create: (tx, data) => tx.materialCategory.create({ data }),
  update: (tx, id, data) => tx.materialCategory.update({ where: { id }, data }),
  remove: (tx, id) => tx.materialCategory.delete({ where: { id } }),
});

export const defectCategories = defineCategory({
  table: "defect_categories",
  entityType: "defectCategory",
  noun: "不良の分類",
  find: (tx, where) => tx.defectCategory.findFirst({ where }),
  create: (tx, data) => tx.defectCategory.create({ data }),
  update: (tx, id, data) => tx.defectCategory.update({ where: { id }, data }),
  remove: (tx, id) => tx.defectCategory.delete({ where: { id } }),
});

/** 不良を新しく記録するときに選べるのは、使用中の分類だけ。登録済みの分類は、停止したあとも残せる */
export async function assertSelectableDefects(
  tx: Tx,
  ids: (string | null)[],
  currentIds: (string | null)[],
  fieldOf: (id: string) => string,
) {
  const added = [...new Set(ids)].filter((id) => id !== null && !currentIds.includes(id)) as string[];
  if (added.length === 0) return;
  const active = await tx.defectCategory.findMany({ where: { id: { in: added }, isActive: true }, select: { id: true } });
  const missing = added.find((id) => !active.some((row) => row.id === id));
  if (!missing) return;
  const message = "使用中の不良の分類を選択してください。";
  throw new BusinessError(message, { [fieldOf(missing)]: message });
}

/** 品目に新しく付けられるのは、使用中の区分だけ。登録済みの区分は、停止したあとも残せる */
export function assertSelectableCategory(category: { id: string; isActive: boolean } | null, currentId?: string) {
  if (category && (category.isActive || category.id === currentId)) return;
  const message = "使用中の区分を選択してください。";
  throw new BusinessError(message, { categoryId: message });
}
