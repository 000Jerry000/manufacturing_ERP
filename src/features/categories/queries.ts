import "server-only";
import { db } from "@/server/db";

/** 区分の一覧。使用停止にした区分も、登録済みの品目の検索に使うため含める */
const orderBy = [{ sortOrder: "asc" as const }, { code: "asc" as const }];

export const listProductCategories = () => db.productCategory.findMany({ orderBy });
export const listMaterialCategories = () => db.materialCategory.findMany({ orderBy });

/** 区分と、登録した品目の数。使用停止にした品目も数える */
export const listProductCategoryUsage = () =>
  db.productCategory.findMany({ include: { _count: { select: { products: true } } }, orderBy });
export const listMaterialCategoryUsage = () =>
  db.materialCategory.findMany({ include: { _count: { select: { materials: true } } }, orderBy });

export type ProductCategoryRow = Awaited<ReturnType<typeof listProductCategoryUsage>>[number];
export type MaterialCategoryRow = Awaited<ReturnType<typeof listMaterialCategoryUsage>>[number];

/** 不良の分類と、使った回数 */
export const listDefectCategories = () =>
  db.defectCategory.findMany({
    include: { _count: { select: { workLogs: true, inspectionDefects: true, defectReports: true } } },
    orderBy,
  });

export type DefectCategoryRow = Awaited<ReturnType<typeof listDefectCategories>>[number];

/** 分類を使った記録の数 */
export const defectUsage = ({ _count }: DefectCategoryRow) =>
  _count.workLogs + _count.inspectionDefects + _count.defectReports;

/** 不良を記録する画面の選択肢。使用停止の分類は、いま選んでいるものだけを含める */
export async function listDefectOptions(currentIds: string[] = []) {
  return db.defectCategory.findMany({
    where: { OR: [{ isActive: true }, { id: { in: currentIds } }] },
    select: { id: true, name: true },
    orderBy,
  });
}

type Category = { id: string; code: string; name: string; isActive: boolean };

/** 登録画面の選択肢。使用停止の区分は、いま選んでいるものだけを含める */
export const categoryOptions = (categories: Category[], currentId?: string) =>
  categories
    .filter((row) => row.isActive || row.id === currentId)
    .map((row) => ({ value: row.id, label: row.name }));

/** 一覧の絞り込みの選択肢。URL が読みやすいよう、ID ではなくコードを使う */
export const categoryFilterOptions = (categories: Category[]) => [
  { value: "ALL", label: "すべて" },
  ...categories.map((row) => ({ value: row.code, label: row.name })),
];
