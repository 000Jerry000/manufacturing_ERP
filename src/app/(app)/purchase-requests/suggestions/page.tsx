import type { Metadata } from "next";
import { ListFilters } from "@/components/common/data-list";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import { categoryFilterOptions, listMaterialCategories } from "@/features/categories/queries";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { RequestNav } from "@/features/purchase-requests/request-nav";
import { URGENCY } from "@/features/replenishment/calc";
import { listSuggestions } from "@/features/replenishment/queries";
import { suggestionListSchema } from "@/features/replenishment/schema";
import { SuggestionForm } from "@/features/replenishment/suggestion-form";
import { toSuggestionRow } from "@/features/replenishment/suggestion-rows";
import { listSupplierOptions } from "@/features/suppliers/queries";
import { recordFilterOptions, statusFilterOptions } from "@/lib/fields";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "手配の提案" };

const PATH = "/purchase-requests/suggestions";

export default async function SuggestionsPage({ searchParams }: PageProps<"/purchase-requests/suggestions">) {
  const { permissions } = await requirePermission("purchaseRequests.view");
  const showPrice = canViewMaterialCost(permissions);
  const params = withPriceSort(suggestionListSchema.parse(await searchParams), showPrice, "orderBy");
  const [rows, categories, suppliers] = await Promise.all([
    listSuggestions(params),
    listMaterialCategories(),
    listSupplierOptions(),
  ]);

  return (
    <>
      <PageHeader
        title="手配の提案"
        description="在庫、引当、生産計画、発注残と依頼中の数から見込みを計算し、発注点を下回る材料を示します。"
        trail={[{ label: "購買管理" }, { label: "購買依頼", href: "/purchase-requests" }]}
        actions={<ExportButtons path={`${PATH}/export`} params={params} />}
      />
      <RequestNav current={PATH} />
      <ListFilters
        path={PATH}
        params={params}
        filters={[
          { type: "text", name: "q", label: "材料コード・品名・材質・仕入先" },
          { type: "select", name: "urgency", label: "緊急度", options: statusFilterOptions(URGENCY) },
          { type: "select", name: "category", label: "区分", options: categoryFilterOptions(categories) },
          { type: "select", name: "supplier", label: "標準仕入先", options: recordFilterOptions(suppliers) },
        ]}
      />
      <SuggestionForm
        // 条件を変えたら、選択と入力をやり直す
        key={JSON.stringify(params)}
        className="rounded-t-none"
        title="手配が必要な材料"
        rows={rows.map((row) => toSuggestionRow(row, showPrice))}
        empty="条件に一致する材料はありません。"
        canRequest={permissions.has("purchaseRequests.edit")}
        canOrder={permissions.has("purchaseOrders.edit")}
        sorting={{ path: PATH, state: params }}
      />
      <dl className="mt-4 grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-[auto_1fr]">
        <dt className="font-bold">見込み</dt>
        <dd>手持ち − 引当 − 計画中の所要 + 入荷の予定(発注残と、まだ発注していない依頼)</dd>
        <dt className="font-bold">手配する数</dt>
        <dd>見込みを発注点まで戻す数。発注単位に合わせて切り上げます</dd>
        <dt className="font-bold">発注の期限</dt>
        <dd>仕入先の調達日数(稼働日)を見込み、安全在庫を保てる最後の日</dd>
      </dl>
    </>
  );
}
