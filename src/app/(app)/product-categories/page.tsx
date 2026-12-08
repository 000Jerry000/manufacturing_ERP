import type { Metadata } from "next";
import { RelatedLink } from "@/components/common/detail-card";
import {
  createProductCategoryAction,
  removeProductCategoryAction,
  setProductCategoryActiveAction,
  updateProductCategoryAction,
} from "@/features/categories/actions";
import { CategoryPage } from "@/features/categories/category-page";
import { listProductCategoryUsage } from "@/features/categories/queries";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品の区分" };

export default async function ProductCategoriesPage() {
  const { permissions } = await requirePermission("products.view");
  return (
    <CategoryPage
      title="製品の区分"
      description="製品の登録で選ぶ区分です。製品の一覧の絞り込みと、区分ごとの売上や在庫の集計に使います。"
      trail={[{ label: "マスタ管理" }]}
      path="/product-categories"
      rows={await listProductCategoryUsage()}
      usages={[
        {
          label: "製品",
          value: (row) => row._count.products,
          display: (row) => (
            <RelatedLink href={`/products?category=${row.code}&status=all`} allowed={row._count.products > 0}>
              {row._count.products}件
            </RelatedLink>
          ),
        },
      ]}
      canEdit={permissions.has("products.edit")}
      actions={{
        create: createProductCategoryAction,
        update: updateProductCategoryAction,
        setActive: setProductCategoryActiveAction,
        remove: removeProductCategoryAction,
      }}
    />
  );
}
