import type { Metadata } from "next";
import { RelatedLink } from "@/components/common/detail-card";
import {
  createMaterialCategoryAction,
  removeMaterialCategoryAction,
  setMaterialCategoryActiveAction,
  updateMaterialCategoryAction,
} from "@/features/categories/actions";
import { CategoryPage } from "@/features/categories/category-page";
import { listMaterialCategoryUsage } from "@/features/categories/queries";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "材料の区分" };

export default async function MaterialCategoriesPage() {
  const { permissions } = await requirePermission("materials.view");
  return (
    <CategoryPage
      title="材料の区分"
      description="材料の登録で選ぶ区分です。材料の一覧の絞り込みと、区分ごとの使用額や在庫の集計に使います。"
      trail={[{ label: "マスタ管理" }]}
      path="/material-categories"
      rows={await listMaterialCategoryUsage()}
      usages={[
        {
          label: "材料",
          value: (row) => row._count.materials,
          display: (row) => (
            <RelatedLink href={`/materials?category=${row.code}&status=all`} allowed={row._count.materials > 0}>
              {row._count.materials}件
            </RelatedLink>
          ),
        },
      ]}
      canEdit={permissions.has("materials.edit")}
      actions={{
        create: createMaterialCategoryAction,
        update: updateMaterialCategoryAction,
        setActive: setMaterialCategoryActiveAction,
        remove: removeMaterialCategoryAction,
      }}
    />
  );
}
