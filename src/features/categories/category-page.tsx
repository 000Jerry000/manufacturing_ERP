import { Ban, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { type ComponentProps, type ReactNode } from "react";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { ActiveBadge } from "@/components/common/active-badge";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";

type Category = { id: string; code: string; name: string; sortOrder: number; isActive: boolean; version: number };
type Action = ComponentProps<typeof ActionButton>["action"];

type CategoryPageProps<Row extends Category> = {
  /** 画面の名前。登録や削除の確認でも使う */
  title: string;
  description: string;
  trail: { label: string; href?: string }[];
  path: string;
  rows: Row[];
  /** この区分を使っている記録。1 件でもあれば削除できない */
  usages: { label: string; value: (row: Row) => number; display?: (row: Row) => ReactNode }[];
  canEdit: boolean;
  actions: { create: Action; update: Action; setActive: Action; remove: Action };
};

const fieldsOf = (row?: Category): ActionField[] => [
  ...(row ? [] : [{ name: "code", label: "コード", required: true, hint: "英数字で入力します。登録後は変更できません" }]),
  { name: "name", label: "名前", required: true, defaultValue: row?.name },
  { name: "sortOrder", label: "表示順", type: "decimal", required: true, defaultValue: String(row?.sortOrder ?? 100) },
];

/** 製品の区分、材料の区分、不良の分類に共通する管理画面 */
export function CategoryPage<Row extends Category>(props: CategoryPageProps<Row>) {
  const { title, description, trail, path, rows, usages, canEdit, actions } = props;
  return (
    <>
      <PageHeader
        title={title}
        description={description}
        trail={trail}
        actions={
          <>
            <ExportButtons path={`${path}/export`} />
            {canEdit && (
              <ActionButton
                action={actions.create}
                input={{}}
                variant="default"
                success={`${title}を登録しました`}
                dialog={{ title: `${title}の登録`, confirmLabel: "登録する", fields: fieldsOf() }}
              >
                <Plus />
                {title.split("の").at(-1)}を登録
              </ActionButton>
            )}
          </>
        }
      />
      <TableCard
        title={`${rows.length}件`}
        rows={rows}
        rowKey={(row) => row.id}
        empty={`${title}が登録されていません。`}
        columns={[
          { label: "コード", value: (row) => row.code },
          { label: "名前", className: "font-medium", value: (row) => row.name },
          { label: "表示順", align: "right", value: (row) => row.sortOrder },
          ...usages.map(({ label, value, display }) => ({
            label,
            align: "right" as const,
            value: (row: Row) => display?.(row) ?? `${value(row)}件`,
          })),
          {
            label: "状態",
            value: (row) => <ActiveBadge isActive={row.isActive} activeLabel="使用中" inactiveLabel="使用停止" />,
          },
          canEdit && {
            label: "操作",
            align: "right",
            value: (row) => (
              <span className="inline-flex gap-1.5">
                <ActionButton
                  action={actions.setActive}
                  input={{ id: row.id, isActive: !row.isActive }}
                  size="sm"
                  success={row.isActive ? "使用停止にしました" : "再開しました"}
                >
                  {row.isActive ? <Ban /> : <RotateCcw />}
                  {row.isActive ? "停止" : "再開"}
                </ActionButton>
                {usages.every((usage) => usage.value(row) === 0) && (
                  <ActionButton
                    action={actions.remove}
                    input={{ id: row.id }}
                    size="sm"
                    success={`${title}を削除しました`}
                    dialog={{
                      title: `${title}「${row.name}」を削除しますか?`,
                      description: "元に戻すことはできません。",
                      confirmLabel: "削除する",
                      destructive: true,
                    }}
                  >
                    <Trash2 />
                    削除
                  </ActionButton>
                )}
                <ActionButton
                  action={actions.update}
                  input={{ id: row.id, version: row.version }}
                  size="sm"
                  success={`${title}を変更しました`}
                  dialog={{
                    title: `${title}の変更`,
                    description: "名前を変えると、これまでの記録にも新しい名前を表示します。",
                    confirmLabel: "変更を保存",
                    fields: fieldsOf(row),
                  }}
                >
                  <Pencil />
                  変更
                </ActionButton>
              </span>
            ),
          },
        ]}
      />
    </>
  );
}
