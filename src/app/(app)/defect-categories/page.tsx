import type { Metadata } from "next";
import {
  createDefectCategoryAction,
  removeDefectCategoryAction,
  setDefectCategoryActiveAction,
  updateDefectCategoryAction,
} from "@/features/categories/actions";
import { CategoryPage } from "@/features/categories/category-page";
import { listDefectCategories } from "@/features/categories/queries";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "不良の分類" };

export default async function DefectCategoriesPage() {
  const { permissions } = await requirePermission("inspections.view");
  return (
    <CategoryPage
      title="不良の分類"
      description="作業実績、検査、不適合で選ぶ不良の種類です。品質の分析では、この分類ごとに集計します。"
      trail={[{ label: "品質管理" }]}
      path="/defect-categories"
      rows={await listDefectCategories()}
      usages={[
        { label: "作業実績", value: (row) => row._count.workLogs },
        { label: "検査", value: (row) => row._count.inspectionDefects },
        { label: "不適合", value: (row) => row._count.defectReports },
      ]}
      canEdit={permissions.has("inspections.edit")}
      actions={{
        create: createDefectCategoryAction,
        update: updateDefectCategoryAction,
        setActive: setDefectCategoryActiveAction,
        remove: removeDefectCategoryAction,
      }}
    />
  );
}
