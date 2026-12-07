import "server-only";
import { db } from "@/server/db";

/** 区分の一覧。使用停止にした区分も、登録済みの品目の検索に使うため含める */
const orderBy = [{ sortOrder: "asc" as const }, { code: "asc" as const }];

export const listProductCategories = () => db.productCategory.findMany({ orderBy });
export const listMaterialCategories = () => db.materialCategory.findMany({ orderBy });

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
