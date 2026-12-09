import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { DataList } from "@/components/common/data-list";
import { createPriorSaleAction, removePriorSaleAction, updatePriorSaleAction } from "@/features/prior-sales/actions";
import { monthOfSale } from "@/features/prior-sales/columns";
import { type PriorSaleRow, lastPriorMonth, listPriorSaleYears, listPriorSales } from "@/features/prior-sales/queries";
import { priorSaleListSchema } from "@/features/prior-sales/schema";
import { canEditPriorSales } from "@/features/prior-sales/service";
import { SalesNav } from "@/features/sales/sales-nav";
import { formatYen } from "@/lib/format";
import { marginOf } from "@/lib/money";
import { monthLabel } from "@/lib/work-calendar";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "導入前の売上" };

const fieldsOf = (row?: PriorSaleRow, last = ""): ActionField[] => [
  ...(row ? [] : [{ name: "month", label: "月", type: "month" as const, required: true, hint: `${monthLabel(last)}まで登録できます` }]),
  { name: "amount", label: "売上高(税抜)", type: "decimal", required: true, suffix: "円", defaultValue: row?.amount.toString() },
  { name: "cost", label: "売上原価", type: "decimal", required: true, suffix: "円", defaultValue: row?.cost.toString() },
  { name: "notes", label: "備考", defaultValue: row?.notes },
];

export default async function PriorSalesPage({ searchParams }: PageProps<"/sales/prior">) {
  const { permissions } = await requirePermission("sales.view");
  const params = priorSaleListSchema.parse(await searchParams);
  const [{ total, rows }, years, last] = await Promise.all([
    listPriorSales(params),
    listPriorSaleYears(),
    lastPriorMonth(db),
  ]);
  const showCost = permissions.has("costs.view");
  const canEdit = canEditPriorSales(permissions);

  return (
    <DataList
      title="導入前の売上"
      description="このシステムを使い始める前の、月ごとの売上です。前年との比較だけに使い、売上の一覧、請求、得意先や製品ごとの集計には含めません。"
      trail={[{ label: "売上", href: "/sales" }]}
      path="/sales/prior"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => monthOfSale(row)}
      empty="導入前の売上は登録されていません。登録すると、前年との比較に使えます。"
      filters={[
        {
          type: "select",
          name: "year",
          label: "年",
          options: [{ value: "ALL", label: "すべて" }, ...years.map((year) => ({ value: year, label: `${year}年` }))],
        },
      ]}
      actions={
        canEdit && (
          <ActionButton
            action={createPriorSaleAction}
            input={{}}
            variant="default"
            success="導入前の売上を登録しました"
            dialog={{
              title: "導入前の売上の登録",
              description: "会計の記録などで確認した、月ごとの合計を入力します。",
              confirmLabel: "登録する",
              fields: fieldsOf(undefined, last),
            }}
          >
            <Plus />
            導入前の売上を登録
          </ActionButton>
        )
      }
      columns={[
        { label: "月", sortKey: "month", className: "font-medium", value: monthOfSale },
        { label: "売上高", sortKey: "amount", align: "right", value: (row) => formatYen(row.amount) },
        showCost && { label: "売上原価", align: "right", value: (row) => formatYen(row.cost) },
        showCost && { label: "粗利", align: "right", value: (row) => formatYen(row.amount.sub(row.cost)) },
        showCost && { label: "粗利率", align: "right", value: (row) => marginOf(row.amount, row.cost).rate },
        { label: "備考", className: "min-w-48 whitespace-normal", value: (row) => row.notes },
        canEdit && {
          label: "操作",
          align: "action",
          value: (row) => (
            <span className="inline-flex gap-1.5">
              <ActionButton
                action={removePriorSaleAction}
                input={{ id: row.id, version: row.version }}
                size="sm"
                success="導入前の売上を削除しました"
                dialog={{
                  title: `${monthOfSale(row)}の売上を削除しますか?`,
                  description: "前年との比較に使えなくなります。削除した内容は、監査ログで確認できます。",
                  confirmLabel: "削除する",
                  destructive: true,
                }}
              >
                <Trash2 />
                削除
              </ActionButton>
              <ActionButton
                action={updatePriorSaleAction}
                input={{ id: row.id, version: row.version }}
                size="sm"
                success="導入前の売上を変更しました"
                dialog={{ title: `${monthOfSale(row)}の売上の変更`, confirmLabel: "変更を保存", fields: fieldsOf(row) }}
              >
                <Pencil />
                変更
              </ActionButton>
            </span>
          ),
        },
      ]}
    >
      <SalesNav current="/sales/prior" />
    </DataList>
  );
}
