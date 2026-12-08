import { Ban, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { ActiveBadge } from "@/components/common/active-badge";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import {
  createDefectCategoryAction,
  removeDefectCategoryAction,
  setDefectCategoryActiveAction,
  updateDefectCategoryAction,
} from "@/features/categories/actions";
import { type DefectCategoryRow, defectUsage, listDefectCategories } from "@/features/categories/queries";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "不良の分類" };

const fieldsOf = (row?: DefectCategoryRow): ActionField[] => [
  ...(row ? [] : [{ name: "code", label: "コード", required: true, hint: "英数字で入力します。登録後は変更できません" }]),
  { name: "name", label: "名前", required: true, defaultValue: row?.name },
  { name: "sortOrder", label: "表示順", type: "decimal", required: true, defaultValue: String(row?.sortOrder ?? 100) },
];

export default async function DefectCategoriesPage() {
  const { permissions } = await requirePermission("inspections.view");
  const rows = await listDefectCategories();
  const canEdit = permissions.has("inspections.edit");

  return (
    <>
      <PageHeader
        title="不良の分類"
        description="作業実績、検査、不適合で選ぶ不良の種類です。品質の分析では、この分類ごとに集計します。"
        trail={[{ label: "品質管理" }]}
        actions={
          <>
            <ExportButtons path="/defect-categories/export" params={{}} />
            {canEdit && (
              <ActionButton
                action={createDefectCategoryAction}
                input={{}}
                variant="default"
                success="不良の分類を登録しました"
                dialog={{ title: "不良の分類の登録", confirmLabel: "登録する", fields: fieldsOf() }}
              >
                <Plus />
                分類を登録
              </ActionButton>
            )}
          </>
        }
      />
      <TableCard
        title={`${rows.length}件`}
        rows={rows}
        rowKey={(row) => row.id}
        empty="不良の分類が登録されていません。"
        columns={[
          { label: "コード", value: (row) => row.code },
          { label: "名前", className: "font-medium", value: (row) => row.name },
          { label: "表示順", align: "right", value: (row) => row.sortOrder },
          { label: "作業実績", align: "right", value: (row) => `${row._count.workLogs}件` },
          { label: "検査", align: "right", value: (row) => `${row._count.inspectionDefects}件` },
          { label: "不適合", align: "right", value: (row) => `${row._count.defectReports}件` },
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
                  action={setDefectCategoryActiveAction}
                  input={{ id: row.id, isActive: !row.isActive }}
                  size="sm"
                  success={row.isActive ? "使用停止にしました" : "再開しました"}
                >
                  {row.isActive ? <Ban /> : <RotateCcw />}
                  {row.isActive ? "停止" : "再開"}
                </ActionButton>
                {defectUsage(row) === 0 && (
                  <ActionButton
                    action={removeDefectCategoryAction}
                    input={{ id: row.id }}
                    size="sm"
                    success="不良の分類を削除しました"
                    dialog={{
                      title: `不良の分類「${row.name}」を削除しますか?`,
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
                  action={updateDefectCategoryAction}
                  input={{ id: row.id, version: row.version }}
                  size="sm"
                  success="不良の分類を変更しました"
                  dialog={{
                    title: "不良の分類の変更",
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
