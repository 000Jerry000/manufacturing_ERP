import { Ban, Check, CheckCheck, ClipboardCheck, Pencil, Plus, RotateCcw, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import { Button } from "@/components/ui/button";
import {
  addCorrectiveActionAction,
  cancelDefectReportAction,
  closeDefectReportAction,
  completeCorrectiveActionAction,
  investigateDefectAction,
  removeCorrectiveActionAction,
  reopenDefectReportAction,
  returnCorrectiveActionAction,
  verifyCorrectiveActionAction,
} from "@/features/defect-reports/actions";
import type { DefectReportDetail } from "@/features/defect-reports/queries";
import { ACTION_TYPE_LABELS, DISPOSITION_LABELS } from "@/features/defect-reports/schema";
import { optionsOf } from "@/lib/fields";
import { businessToday } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import type { CurrentUser } from "@/server/auth/session";

const isActive = (report: DefectReportDetail) => report.status === "OPEN" || report.status === "IN_PROGRESS";

/** 完了にできる条件。満たさない間は、ボタンの代わりに足りないものを画面で示す */
export function missingForClose(report: DefectReportDetail): string[] {
  return [
    ...(report.cause && report.disposition ? [] : ["原因と、不適合品の扱いの記録"]),
    ...(report.actions.length === 0 ? ["対策の登録"] : []),
    ...(report.actions.some((action) => action.status === "OPEN") ? ["対策の実施"] : []),
    ...(report.actions.some((action) => action.status === "DONE") ? ["対策の効果の確認"] : []),
  ];
}

export function DefectReportActions({ report, user }: { report: DefectReportDetail; user: CurrentUser }) {
  const target = { id: report.id, version: report.version };
  const canEdit = user.permissions.has("inspections.edit");
  const canApprove = user.permissions.has("inspections.approve");

  return (
    <>
      {report.status !== "CANCELLED" && <PdfLink href={`/defect-reports/${report.id}/pdf`}>報告書</PdfLink>}
      {isActive(report) && canApprove && (
        <ActionButton
          action={cancelDefectReportAction}
          input={target}
          success="不適合を取り消しました"
          dialog={{
            title: "不適合を取り消す",
            description: "誤って報告した場合に取り消します。取り消した不適合は元に戻せません。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          報告を取消
        </ActionButton>
      )}
      {isActive(report) && canEdit && (
        <Button variant="outline" asChild>
          <Link href={`/defect-reports/${report.id}/edit`}>
            <Pencil />
            編集
          </Link>
        </Button>
      )}
      {isActive(report) && canApprove && missingForClose(report).length === 0 && (
        <ActionButton
          action={closeDefectReportAction}
          input={target}
          variant="default"
          success="不適合を完了にしました"
          dialog={{
            title: "不適合を完了にする",
            description: "すべての対策の効果を確認しました。完了にすると、内容を変更できなくなります。",
            confirmLabel: "完了にする",
            fields: [{ name: "closeNotes", label: "所見", type: "textarea" }],
          }}
        >
          <CheckCheck />
          完了にする
        </ActionButton>
      )}
      {report.status === "CLOSED" && canApprove && (
        <ActionButton
          action={reopenDefectReportAction}
          input={target}
          success="不適合を再開しました"
          dialog={{
            title: "不適合を再開する",
            description: "再発したときなどに、対策を追加できるようにします。",
            confirmLabel: "再開する",
            fields: [{ name: "reason", label: "再開の理由", type: "textarea", required: true }],
          }}
        >
          <RotateCcw />
          再開
        </ActionButton>
      )}
    </>
  );
}

export function InvestigationButton({ report, user }: { report: DefectReportDetail; user: CurrentUser }) {
  if (!isActive(report) || !user.permissions.has("inspections.edit")) return null;
  const dispositions = optionsOf(DISPOSITION_LABELS).filter((option) => option.value !== "RETURN" || report.supplierId);
  return (
    <ActionButton
      action={investigateDefectAction}
      input={{ id: report.id, version: report.version }}
      size="sm"
      variant={report.cause ? "outline" : "default"}
      success="原因と扱いを記録しました"
      dialog={{
        title: "原因と不適合品の扱い",
        description: "廃棄や返品をしたときの在庫は、検査の承認、在庫の調整、仕入先への返品で登録します。",
        confirmLabel: "記録する",
        fields: [
          { name: "cause", label: "原因", type: "textarea", required: true, defaultValue: report.cause },
          {
            name: "disposition",
            label: "不適合品の扱い",
            type: "select",
            required: true,
            options: dispositions,
            defaultValue: report.disposition ?? undefined,
          },
          { name: "dispositionNotes", label: "扱いの補足", defaultValue: report.dispositionNotes },
        ],
      }}
    >
      <Pencil />
      {report.cause ? "変更" : "原因と扱いを記録"}
    </ActionButton>
  );
}

type AddActionButtonProps = {
  report: DefectReportDetail;
  user: CurrentUser;
  assignees: { value: string; label: string }[];
};

/** 期限の初期値(日) */
const DUE_DAYS = 14;

export function AddActionButton({ report, user, assignees }: AddActionButtonProps) {
  if (!isActive(report) || !user.permissions.has("inspections.edit")) return null;
  return (
    <ActionButton
      action={addCorrectiveActionAction}
      input={{ id: report.id, version: report.version }}
      size="sm"
      variant={report.actions.length === 0 ? "default" : "outline"}
      success="対策を登録しました"
      dialog={{
        title: "対策の登録",
        description: "担当する人に通知します。",
        confirmLabel: "登録する",
        fields: [
          {
            name: "type",
            label: "対策の種類",
            type: "select",
            required: true,
            options: optionsOf(ACTION_TYPE_LABELS),
            defaultValue: report.actions.length === 0 ? "IMMEDIATE" : "CORRECTIVE",
            hint: "応急処置は広がりを止めること、是正処置は原因をなくすこと、予防処置はほかへの展開です",
          },
          { name: "description", label: "対策の内容", type: "textarea", required: true },
          { name: "assigneeId", label: "担当する人", type: "select", required: true, options: assignees },
          {
            name: "dueDate",
            label: "期限",
            type: "date",
            required: true,
            defaultValue: addCalendarDays(businessToday(), DUE_DAYS),
          },
        ],
      }}
    >
      <Plus />
      対策を登録
    </ActionButton>
  );
}

type Action = DefectReportDetail["actions"][number];

/** 対策 1 件の操作。実施を記録した本人には、効果の確認を出さない */
export function CorrectiveActionButtons({ report, action, user }: { report: DefectReportDetail; action: Action; user: CurrentUser }) {
  if (!isActive(report)) return null;
  const input = { id: action.id };
  const canVerify =
    user.permissions.has("inspections.approve") && (user.isAdmin || action.completedById !== user.id);
  if (action.status === "OPEN" && user.permissions.has("inspections.edit")) {
    return (
      <span className="inline-flex gap-1.5">
        <ActionButton
          action={removeCorrectiveActionAction}
          input={input}
          size="sm"
          success="対策を削除しました"
          dialog={{
            title: "対策を削除しますか?",
            description: action.description,
            confirmLabel: "削除する",
            destructive: true,
          }}
        >
          <Trash2 />
          削除
        </ActionButton>
        <ActionButton
          action={completeCorrectiveActionAction}
          input={input}
          size="sm"
          variant="default"
          success="対策の実施を記録しました"
          dialog={{
            title: "対策の実施を記録",
            description: action.description,
            confirmLabel: "記録する",
            fields: [
              { name: "completedOn", label: "実施日", type: "date", required: true, defaultValue: businessToday() },
              { name: "result", label: "実施した内容", type: "textarea", required: true },
            ],
          }}
        >
          <Check />
          実施を記録
        </ActionButton>
      </span>
    );
  }
  if (action.status !== "DONE" || !canVerify) return null;
  return (
    <span className="inline-flex gap-1.5">
      <ActionButton
        action={returnCorrectiveActionAction}
        input={input}
        size="sm"
        success="対策をやり直しにしました"
        dialog={{
          title: "対策をやり直しにする",
          description: "効果が足りないときに、未実施に戻します。",
          confirmLabel: "やり直しにする",
          fields: [{ name: "reason", label: "やり直す理由", type: "textarea", required: true }],
        }}
      >
        <Undo2 />
        やり直し
      </ActionButton>
      <ActionButton
        action={verifyCorrectiveActionAction}
        input={input}
        size="sm"
        variant="default"
        success="対策の効果を確認しました"
        dialog={{
          title: "対策の効果を確認",
          description: action.result,
          confirmLabel: "確認済みにする",
          fields: [
            {
              name: "verification",
              label: "確認した結果",
              type: "textarea",
              required: true,
              hint: "再発の有無など、効果があったと判断した根拠を入力します",
            },
          ],
        }}
      >
        <ClipboardCheck />
        効果を確認
      </ActionButton>
    </span>
  );
}
