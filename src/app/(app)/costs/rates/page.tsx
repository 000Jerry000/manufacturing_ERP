import { CalendarPlus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import {
  addCostPolicyAction,
  addEmployeeRateAction,
  addProcessRateAction,
  removeCostPolicyAction,
  removeEmployeeRateAction,
  removeProcessRateAction,
} from "@/features/cost-rates/actions";
import { overheadRateText } from "@/features/cost-rates/columns";
import { listCostPolicies, listEmployeeRates, listProcessRates } from "@/features/cost-rates/queries";
import { RateStateBadge } from "@/features/cost-rates/rate-state";
import { LABOR_METHOD_LABELS, OVERHEAD_METHOD_LABELS, effectiveFromLabel } from "@/features/cost-rates/schema";
import { CostNav } from "@/features/costs/cost-nav";
import { optionsOf } from "@/lib/fields";
import { businessToday, formatDate, formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "単価と配賦" };

type Value = { toString(): string };

const hourly = (value: Value | undefined) => (value ? `${formatDecimal(value)}円/時` : "–");

const effectiveField = (): ActionField => ({
  name: "effectiveFrom",
  label: "適用開始日",
  type: "date",
  required: true,
  defaultValue: businessToday(),
  hint: "今日以降の日付を入力します",
});

const rateField = (name: string, label: string, value: Value | undefined): ActionField => ({
  name,
  label,
  type: "decimal",
  required: true,
  suffix: "円/時",
  defaultValue: value?.toString(),
});

const notesField: ActionField = { name: "notes", label: "備考", hint: "改定の理由などを残せます" };

/** これから適用する単価と、その取り消し */
function NextRate({
  next,
  text,
  action,
  canEdit,
}: {
  next: { id: string; effectiveFrom: Date } | null;
  text: string;
  action: typeof removeProcessRateAction;
  canEdit: boolean;
}) {
  if (!next) return "–";
  return (
    <span className="inline-flex items-center gap-2">
      <span>
        {formatDate(next.effectiveFrom)}から {text}
      </span>
      {canEdit && (
        <ActionButton
          action={action}
          input={{ id: next.id }}
          size="sm"
          success="予定していた単価を取り消しました"
          dialog={{
            title: "予定している単価を取り消しますか?",
            description: `${formatDate(next.effectiveFrom)}から適用する予定の単価を取り消します。`,
            confirmLabel: "取り消す",
            destructive: true,
          }}
        >
          <Trash2 />
          取消
        </ActionButton>
      )}
    </span>
  );
}

export default async function CostRatesPage() {
  const { permissions } = await requirePermission("costs.view");
  const canEdit = permissions.has("costs.edit");
  const [{ current, rows: policies }, processes, employees] = await Promise.all([
    listCostPolicies(),
    listProcessRates(),
    listEmployeeRates(),
  ]);

  return (
    <>
      <PageHeader
        title="単価と配賦"
        description="製造原価の計算に使う時間単価と、製造間接費の配賦方法です。適用を始める日ごとに登録し、過去の原価は変えません。"
        trail={[{ label: "生産管理" }, { label: "製造原価", href: "/costs" }]}
        actions={
          <>
            <ExportButtons path="/costs/rates/export" params={{}} />
            {canEdit && (
              <ActionButton
                action={addCostPolicyAction}
                input={{}}
                variant="default"
                success="原価計算の基準を登録しました"
                dialog={{
                  title: "原価計算の基準の登録",
                  description: "適用開始日からあとの作業と出庫に使います。それより前の原価は変わりません。",
                  confirmLabel: "登録する",
                  fields: [
                    effectiveField(),
                    {
                      name: "laborMethod",
                      label: "労務費の計算方法",
                      type: "select",
                      required: true,
                      options: optionsOf(LABOR_METHOD_LABELS),
                      defaultValue: current.laborMethod,
                      hint: "社員の単価がない場合は、工程の単価で計算します",
                    },
                    {
                      name: "overtimePremium",
                      label: "時間外の割増率",
                      type: "decimal",
                      required: true,
                      suffix: "%",
                      defaultValue: current.overtimePremium.toString(),
                    },
                    {
                      name: "overheadMethod",
                      label: "製造間接費の配賦方法",
                      type: "select",
                      required: true,
                      options: optionsOf(OVERHEAD_METHOD_LABELS),
                      defaultValue: current.overheadMethod,
                    },
                    {
                      name: "overheadRate",
                      label: "配賦の単価・率",
                      type: "decimal",
                      required: true,
                      defaultValue: current.overheadRate.toString(),
                      hint: "共通の時間単価は円/時、配賦率は%で入力します。工程ごとの単価では使いません",
                    },
                    notesField,
                  ],
                }}
              >
                <CalendarPlus />
                基準を登録
              </ActionButton>
            )}
          </>
        }
      />
      <CostNav current="/costs/rates" />
      <div className="grid gap-5">
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <DetailCard
            title="適用中の基準"
            items={[
              ["適用開始日", effectiveFromLabel(current.effectiveFrom)],
              ["労務費の計算方法", LABOR_METHOD_LABELS[current.laborMethod]],
              ["時間外の割増率", `${formatDecimal(current.overtimePremium)}%`],
              ["製造間接費の配賦方法", OVERHEAD_METHOD_LABELS[current.overheadMethod]],
              ["配賦の単価・率", overheadRateText(current) || "工程ごとの単価"],
              ["備考", current.notes],
            ]}
          />
          <TableCard
            title="基準の履歴"
            rows={policies}
            rowKey={(row) => row.id}
            empty=""
            columns={[
              { label: "適用開始日", value: (row) => effectiveFromLabel(row.effectiveFrom) },
              {
                label: "内容",
                className: "whitespace-normal",
                value: (row) => (
                  <>
                    {OVERHEAD_METHOD_LABELS[row.overheadMethod]} {overheadRateText(row)}
                    <span className="block text-xs text-muted-foreground">
                      {LABOR_METHOD_LABELS[row.laborMethod]}、時間外の割増 {formatDecimal(row.overtimePremium)}%
                      {row.notes && `(${row.notes})`}
                    </span>
                  </>
                ),
              },
              {
                label: "状態",
                align: "right",
                value: (row) =>
                  row.isFuture && canEdit ? (
                    <ActionButton
                      action={removeCostPolicyAction}
                      input={{ id: row.id }}
                      size="sm"
                      success="予定していた基準を取り消しました"
                      dialog={{
                        title: "予定している基準を取り消しますか?",
                        description: `${formatDate(row.effectiveFrom)}から適用する予定の基準を取り消します。`,
                        confirmLabel: "取り消す",
                        destructive: true,
                      }}
                    >
                      <Trash2 />
                      取消
                    </ActionButton>
                  ) : (
                    <RateStateBadge row={row} />
                  ),
              },
            ]}
          />
        </div>
        <TableCard
          title="工程ごとの時間単価"
          rows={processes}
          rowKey={(row) => row.id}
          empty="社内で行う工程が登録されていません。"
          columns={[
            { label: "コード", value: (row) => row.code },
            { label: "工程", className: "font-medium", value: (row) => row.name },
            { label: "労務費", align: "right", value: (row) => hourly(row.current?.laborRate) },
            { label: "経費", align: "right", value: (row) => hourly(row.current?.overheadRate) },
            {
              label: "適用開始日",
              value: (row) => (row.current ? effectiveFromLabel(row.current.effectiveFrom) : "–"),
            },
            {
              label: "次の単価",
              value: ({ next }) => (
                <NextRate
                  next={next}
                  text={`労務費 ${hourly(next?.laborRate)}、経費 ${hourly(next?.overheadRate)}`}
                  action={removeProcessRateAction}
                  canEdit={canEdit}
                />
              ),
            },
            canEdit && {
              label: "操作",
              align: "right",
              value: (row) => (
                <ActionButton
                  action={addProcessRateAction}
                  input={{ processId: row.id }}
                  size="sm"
                  success="時間単価を登録しました"
                  dialog={{
                    title: `「${row.name}」の時間単価の改定`,
                    description: "適用開始日からあとの作業と、これから立てる製造計画に使います。",
                    confirmLabel: "登録する",
                    fields: [
                      effectiveField(),
                      rateField("laborRate", "労務費", row.current?.laborRate),
                      rateField("overheadRate", "経費", row.current?.overheadRate),
                      notesField,
                    ],
                  }}
                >
                  <CalendarPlus />
                  改定
                </ActionButton>
              ),
            },
          ]}
        />
        <TableCard
          title="社員ごとの時間単価"
          aside={
            <p className="text-xs text-muted-foreground">
              {current.laborMethod === "EMPLOYEE" ? "現在の基準で使っています" : "現在の基準では使っていません"}
            </p>
          }
          rows={employees}
          rowKey={(row) => row.id}
          empty="作業実績を登録した社員がいません。"
          columns={[
            { label: "社員番号", value: (row) => row.code },
            { label: "氏名", className: "font-medium", value: (row) => row.name },
            { label: "部署", value: (row) => row.department.name },
            { label: "時間単価", align: "right", value: (row) => hourly(row.current?.hourlyRate) },
            {
              label: "適用開始日",
              value: (row) => (row.current ? effectiveFromLabel(row.current.effectiveFrom) : "–"),
            },
            {
              label: "次の単価",
              value: ({ next }) => (
                <NextRate
                  next={next}
                  text={hourly(next?.hourlyRate)}
                  action={removeEmployeeRateAction}
                  canEdit={canEdit}
                />
              ),
            },
            canEdit && {
              label: "操作",
              align: "right",
              value: (row) => (
                <ActionButton
                  action={addEmployeeRateAction}
                  input={{ employeeId: row.id }}
                  size="sm"
                  success="時間単価を登録しました"
                  dialog={{
                    title: `${row.name}さんの時間単価`,
                    description: "給与、賞与、会社が負担する保険料を、年間の勤務時間で割った金額を登録します。",
                    confirmLabel: "登録する",
                    fields: [effectiveField(), rateField("hourlyRate", "時間単価", row.current?.hourlyRate), notesField],
                  }}
                >
                  <CalendarPlus />
                  {row.current ? "改定" : "登録"}
                </ActionButton>
              ),
            },
          ]}
        />
      </div>
    </>
  );
}
