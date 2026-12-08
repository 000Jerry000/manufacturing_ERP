import { Ban, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/common/action-button";
import { ActiveBadge } from "@/components/common/active-badge";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import {
  createLocationAction,
  removeLocationAction,
  setLocationActiveAction,
  updateLocationAction,
} from "@/features/locations/actions";
import type { LocationRow } from "@/features/locations/queries";

const fieldsOf = (row?: LocationRow) => [
  {
    name: "code",
    label: "棚番",
    required: true,
    defaultValue: row?.code,
    hint: "「A-01-02」のように、列・段・間口などを英数字とハイフンで入力します",
  },
  { name: "name", label: "説明", defaultValue: row?.name, hint: "置くものや、場所の目印など" },
];

const SHOWN = 5;

/** 倉庫の中の棚番の一覧 */
export function LocationTable({ warehouseId, rows, canEdit }: {
  warehouseId: string;
  rows: LocationRow[];
  canEdit: boolean;
}) {
  return (
    <TableCard
      className="mt-4"
      title={`棚番(${rows.length}件)`}
      aside={
        canEdit && (
          <ActionButton
            action={createLocationAction}
            input={{ warehouseId }}
            variant="default"
            success="棚番を登録しました"
            dialog={{ title: "棚番の登録", confirmLabel: "登録する", fields: fieldsOf() }}
          >
            <Plus />
            棚番を登録
          </ActionButton>
        )
      }
      rows={rows}
      rowKey={(row) => row.id}
      empty="棚番が登録されていません。"
      columns={[
        { label: "棚番", className: "font-medium tabular-nums", value: (row) => row.code },
        { label: "説明", value: (row) => row.name || "–" },
        {
          label: "置いている品目",
          className: "min-w-72 whitespace-normal",
          value: ({ items }) =>
            items.length === 0 ? (
              "–"
            ) : (
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                {items.slice(0, SHOWN).map(({ item }) => (
                  <RelatedLink key={item.id} href={`/inventory/${item.id}`} allowed>
                    {item.code} {item.name}
                  </RelatedLink>
                ))}
                {items.length > SHOWN && `ほか${items.length - SHOWN}件`}
              </span>
            ),
        },
        {
          label: "状態",
          value: (row) => <ActiveBadge isActive={row.isActive} activeLabel="使用中" inactiveLabel="使用停止" />,
        },
        canEdit && {
          label: "操作",
          align: "action",
          value: (row) => (
            <span className="inline-flex gap-1.5">
              {row.items.length === 0 && (
                <>
                  <ActionButton
                    action={setLocationActiveAction}
                    input={{ id: row.id, isActive: !row.isActive }}
                    size="sm"
                    success={row.isActive ? "使用停止にしました" : "再開しました"}
                  >
                    {row.isActive ? <Ban /> : <RotateCcw />}
                    {row.isActive ? "停止" : "再開"}
                  </ActionButton>
                  <ActionButton
                    action={removeLocationAction}
                    input={{ id: row.id }}
                    size="sm"
                    success="棚番を削除しました"
                    dialog={{
                      title: `棚番「${row.code}」を削除しますか?`,
                      description: "元に戻すことはできません。",
                      confirmLabel: "削除する",
                      destructive: true,
                    }}
                  >
                    <Trash2 />
                    削除
                  </ActionButton>
                </>
              )}
              <ActionButton
                action={updateLocationAction}
                input={{ id: row.id, version: row.version }}
                size="sm"
                success="棚番を変更しました"
                dialog={{ title: "棚番の変更", confirmLabel: "変更を保存", fields: fieldsOf(row) }}
              >
                <Pencil />
                変更
              </ActionButton>
            </span>
          ),
        },
      ]}
    />
  );
}
