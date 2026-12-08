import { Ban, Check, Play, RotateCcw, Square } from "lucide-react";
import Link from "next/link";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { listDefectOptions } from "@/features/categories/queries";
import {
  cancelWorkAction,
  completeOperationAction,
  finishWorkAction,
  reopenOperationAction,
  startWorkAction,
} from "@/features/work-logs/actions";
import type { WorkLogRow } from "@/features/work-logs/queries";
import { WORK_TYPE_LABELS } from "@/features/work-logs/schema";
import { NOT_SELECTED, optionsOf } from "@/lib/fields";
import { formatDateTime, formatDecimal } from "@/lib/format";

/** 作業の登録と終了で共通の、出来高の入力欄 */
const resultFields = (unit: string, defects: { id: string; name: string }[]): ActionField[] => [
  { name: "goodQuantity", label: "良品数", type: "decimal", suffix: unit, hint: "できた分だけ入力します。段取りだけなら空欄にします" },
  { name: "defectQuantity", label: "不良数", type: "decimal", suffix: unit },
  {
    name: "defectCategoryId",
    label: "不良の分類",
    type: "select",
    defaultValue: NOT_SELECTED,
    options: [{ value: NOT_SELECTED, label: "不良なし" }, ...defects.map((row) => ({ value: row.id, label: row.name }))],
  },
  {
    name: "complete",
    label: "この工程",
    type: "select",
    defaultValue: "NO",
    options: [
      { value: "NO", label: "まだ続く" },
      { value: "YES", label: "これで完了にする" },
    ],
  },
  { name: "notes", label: "備考" },
];

export function StartWorkButton({ operationId, label, hasStarted, isReady = true }: {
  operationId: string;
  label: string;
  /** 作業を始めたことがある工程では、加工を初期値にする */
  hasStarted: boolean;
  /** 前の工程を待っているものは、目立たせない */
  isReady?: boolean;
}) {
  return (
    <ActionButton
      action={startWorkAction}
      input={{ operationId }}
      size="sm"
      variant={isReady ? "default" : "outline"}
      success="作業を始めました"
      dialog={{
        title: "作業を始める",
        description: `${label}の作業時間を、いまから計ります。`,
        confirmLabel: "開始する",
        fields: [
          {
            name: "workType",
            label: "作業の種類",
            type: "select",
            required: true,
            defaultValue: hasStarted ? "RUN" : "SETUP",
            options: optionsOf(WORK_TYPE_LABELS),
          },
        ],
      }}
    >
      <Play />
      開始
    </ActionButton>
  );
}

export function CompleteOperationButton({ operationId, label }: { operationId: string; label: string }) {
  return (
    <ActionButton
      action={completeOperationAction}
      input={{ id: operationId }}
      size="sm"
      success={`${label}を完了にしました`}
    >
      <Check />
      完了
    </ActionButton>
  );
}

export function ReopenOperationButton({ operationId, label }: { operationId: string; label: string }) {
  return (
    <ActionButton
      action={reopenOperationAction}
      input={{ id: operationId }}
      size="sm"
      variant="ghost"
      success={`${label}を作業中に戻しました`}
      dialog={{
        title: "工程の完了を取り消しますか?",
        description: `${label}を作業中に戻し、実績を直せるようにします。`,
        confirmLabel: "作業中に戻す",
      }}
    >
      <RotateCcw />
      完了を取消
    </ActionButton>
  );
}

export function CancelWorkButton({ log }: { log: Pick<WorkLogRow, "id" | "version" | "minutes"> }) {
  return (
    <ActionButton
      action={cancelWorkAction}
      input={{ id: log.id, version: log.version }}
      size="sm"
      variant="ghost"
      success="作業実績を取り消しました"
      dialog={{
        title: "作業実績を取り消す",
        description: "工程の数量と原価からも除きます。正しい内容は、新しく登録してください。",
        confirmLabel: "取り消す",
        destructive: true,
        fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
      }}
    >
      <Ban />
      取消
    </ActionButton>
  );
}

/** ログイン中の利用者が進めている作業。終了するまで、現場の画面の先頭に表示する */
export async function CurrentWork({ log }: { log: WorkLogRow | null }) {
  if (!log) return null;
  const defects = await listDefectOptions();
  const { productionOrder, process } = log.operation;
  return (
    <section
      aria-label="作業中"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-surface px-4 py-3"
    >
      <div>
        <p className="text-xs font-bold text-warning">
          作業中({WORK_TYPE_LABELS[log.workType]})
        </p>
        <p className="mt-0.5 font-medium">
          <Link href={`/production-orders/${productionOrder.id}`} className="text-link hover:underline">
            {productionOrder.number}
          </Link>{" "}
          {productionOrder.item.name} / {process.name}
        </p>
        <p className="text-xs text-muted-foreground tabular-nums">
          開始 {log.startedAt && formatDateTime(log.startedAt)}
          {!log.operation.goodQuantity.isZero() &&
            ` / これまでの良品 ${formatDecimal(log.operation.goodQuantity)}${productionOrder.item.unit}`}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <CancelWorkButton log={log} />
        <ActionButton
          action={finishWorkAction}
          input={{ id: log.id, version: log.version }}
          variant="default"
          success="作業を終了し、実績を登録しました"
          dialog={{
            title: "作業を終了する",
            description: `${productionOrder.number} ${process.name}`,
            confirmLabel: "終了して登録",
            fields: [
              { name: "breakMinutes", label: "休憩時間", type: "decimal", required: true, defaultValue: "0", suffix: "分" },
              ...resultFields(productionOrder.item.unit, defects),
            ],
          }}
        >
          <Square />
          終了
        </ActionButton>
      </div>
    </section>
  );
}
