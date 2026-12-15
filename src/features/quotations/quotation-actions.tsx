import { Check, ClipboardCheck, Copy, Pencil, RotateCcw, Send, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import { Button } from "@/components/ui/button";
import {
  approveQuotationAction,
  confirmQuotationAction,
  duplicateQuotationAction,
  loseQuotationAction,
  rejectQuotationAction,
  removeQuotationAction,
  reopenQuotationAction,
  requestQuotationApprovalAction,
  submitQuotationAction,
  withdrawQuotationAction,
} from "@/features/quotations/actions";
import { isCalculated } from "@/features/process-steps/calculation";
import type { QuotationDetail } from "@/features/quotations/queries";
import { EDITABLE_QUOTATION_STATUSES, OFFERED_QUOTATION_STATUSES } from "@/features/quotations/schema";
import { businessToday } from "@/lib/format";
import type { CurrentUser } from "@/server/auth/session";

type QuotationActionsProps = {
  quotation: QuotationDetail;
  user: CurrentUser;
  /** false では、承認を経ずに確定する */
  requiresApproval: boolean;
};

/** 状態と権限に応じて、いま行える操作だけを並べる */
export function QuotationActions({ quotation, user, requiresApproval }: QuotationActionsProps) {
  const { id, number, status, version } = quotation;
  const target = { id, version };
  const canEdit = user.permissions.has("quotations.edit");
  const canApprove =
    user.permissions.has("quotations.approve") && (user.isAdmin || quotation.requestedById !== user.id);
  const isOffered = OFFERED_QUOTATION_STATUSES.includes(status);

  return (
    <>
      <PdfLink href={`/quotations/${id}/pdf`}>見積書</PdfLink>
      {quotation.lines.some(isCalculated) && (
        <PdfLink href={`/quotations/${id}/pdf?breakdown=1`}>見積書(内訳つき)</PdfLink>
      )}
      {canEdit && (
        <ActionButton action={duplicateQuotationAction} input={{ id }} success="見積を複製しました">
          <Copy />
          複製
        </ActionButton>
      )}
      {EDITABLE_QUOTATION_STATUSES.includes(status) && canEdit && (
        <>
          <ActionButton
            action={removeQuotationAction}
            input={target}
            success="見積を削除しました"
            redirectTo="/quotations"
            dialog={{
              title: "見積を削除しますか?",
              description: `見積「${number}」を削除します。元に戻すことはできません。`,
              confirmLabel: "削除する",
              destructive: true,
            }}
          >
            <Trash2 />
            削除
          </ActionButton>
          <Button variant="outline" asChild>
            <Link href={`/quotations/${id}/edit`}>
              <Pencil />
              編集
            </Link>
          </Button>
          {requiresApproval ? (
            <ActionButton
              action={requestQuotationApprovalAction}
              input={target}
              variant="default"
              success="承認を申請しました"
            >
              <Send />
              承認を申請
            </ActionButton>
          ) : (
            <ActionButton
              action={confirmQuotationAction}
              input={target}
              variant="default"
              success="見積を確定しました"
            >
              <Check />
              見積を確定
            </ActionButton>
          )}
        </>
      )}
      {status === "PENDING" && canEdit && (
        <ActionButton action={withdrawQuotationAction} input={target} success="申請を取り下げました">
          <Undo2 />
          申請を取り下げ
        </ActionButton>
      )}
      {status === "PENDING" && canApprove && (
        <>
          <ActionButton
            action={rejectQuotationAction}
            input={target}
            success="見積を差し戻しました"
            dialog={{
              title: "見積を差し戻す",
              description: "申請者に理由を通知します。申請者は、内容を直してもう一度申請できます。",
              confirmLabel: "差し戻す",
              fields: [{ name: "reason", label: "差し戻しの理由", type: "textarea", required: true }],
            }}
          >
            <X />
            差し戻す
          </ActionButton>
          <ActionButton
            action={approveQuotationAction}
            input={target}
            variant="default"
            success="見積を承認しました"
          >
            <Check />
            承認する
          </ActionButton>
        </>
      )}
      {(isOffered || status === "LOST") && canEdit && (
        <ActionButton
          action={reopenQuotationAction}
          input={target}
          success="見積を作成中に戻しました"
          dialog={{
            title: "見積を作成中に戻しますか?",
            description: `内容を編集できるようになります。提出する前に、もう一度${requiresApproval ? "承認" : "確定"}が必要です。`,
            confirmLabel: "作成中に戻す",
          }}
        >
          <RotateCcw />
          作成中に戻す
        </ActionButton>
      )}
      {isOffered && canEdit && (
        <ActionButton
          action={loseQuotationAction}
          input={target}
          success="見積を失注にしました"
          dialog={{
            title: "失注にする",
            description: "失注の理由は、あとで見積の傾向を振り返るために残します。",
            confirmLabel: "失注にする",
            destructive: true,
            fields: [{ name: "reason", label: "失注の理由", type: "textarea", required: true }],
          }}
        >
          <X />
          失注
        </ActionButton>
      )}
      {status === "APPROVED" && canEdit && (
        <ActionButton
          action={submitQuotationAction}
          input={target}
          success="見積を提出済にしました"
          dialog={{
            title: "得意先へ提出した日を記録",
            confirmLabel: "提出済にする",
            fields: [
              { name: "submittedOn", label: "提出日", type: "date", required: true, defaultValue: businessToday() },
            ],
          }}
        >
          <Send />
          提出済にする
        </ActionButton>
      )}
      {isOffered && user.permissions.has("salesOrders.edit") && (
        <Button asChild>
          <Link href={`/sales-orders/new?quotation=${id}`}>
            <ClipboardCheck />
            受注を登録
          </Link>
        </Button>
      )}
    </>
  );
}
