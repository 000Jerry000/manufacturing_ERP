import { Ban, Check, PackageCheck, Pencil, Send, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import { Button } from "@/components/ui/button";
import {
  approveInspectionAction,
  cancelInspectionAction,
  rejectInspectionAction,
  removeInspectionAction,
  requestInspectionApprovalAction,
  withdrawInspectionAction,
} from "@/features/inspections/actions";
import { canApproveInspection } from "@/features/inspections/access";
import type { InspectionDetail } from "@/features/inspections/queries";
import type { InspectionType } from "@/generated/prisma/enums";
import type { CurrentUser } from "@/server/auth/session";

const APPROVE_DESCRIPTIONS: Record<Exclude<InspectionType, "FINAL">, string> = {
  RECEIVING: "不合格の分を、在庫から除きます。",
  IN_PROCESS: "不合格の分を、工程の良品から不良に移します。",
};

const CANCEL_DESCRIPTIONS: Record<InspectionType, string> = {
  RECEIVING: "在庫から除いた分も元に戻します。",
  IN_PROCESS: "不良に移した分も、工程の良品に戻します。",
  FINAL: "入庫した完成品を在庫から除き、完成で消費した部材を在庫に戻して、製造指示を検査待ちに戻します。",
};

export function InspectionActions({ inspection, user }: { inspection: InspectionDetail; user: CurrentUser }) {
  const { id, number, status, type, version } = inspection;
  const target = { id, version };
  const canEdit = user.permissions.has("inspections.edit");
  const isApprover = user.permissions.has("inspections.approve");

  return (
    <>
      {type === "FINAL" && status === "APPROVED" && (
        <PdfLink href={`/inspections/${id}/pdf`}>検査成績書</PdfLink>
      )}
      {status === "DRAFT" && canEdit && (
        <>
          <ActionButton
            action={removeInspectionAction}
            input={target}
            success="検査を削除しました"
            redirectTo="/inspections"
            dialog={{
              title: "検査を削除しますか?",
              description: `検査「${number}」を削除します。元に戻すことはできません。`,
              confirmLabel: "削除する",
              destructive: true,
            }}
          >
            <Trash2 />
            削除
          </ActionButton>
          <Button variant="outline" asChild>
            <Link href={`/inspections/${id}/edit`}>
              <Pencil />
              編集
            </Link>
          </Button>
          <ActionButton
            action={requestInspectionApprovalAction}
            input={target}
            variant="default"
            success="承認を申請しました"
          >
            <Send />
            承認を申請
          </ActionButton>
        </>
      )}
      {((status === "PENDING" && canEdit) || (status === "APPROVED" && isApprover)) && (
        <ActionButton
          action={cancelInspectionAction}
          input={target}
          success="検査を取り消しました"
          dialog={{
            title: "検査を取り消す",
            description:
              status === "APPROVED"
                ? `${CANCEL_DESCRIPTIONS[type]}取り消した検査は元に戻せません。`
                : "取り消した検査は元に戻せません。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          検査取消
        </ActionButton>
      )}
      {status === "PENDING" && canEdit && (
        <ActionButton action={withdrawInspectionAction} input={target} success="申請を取り下げました">
          <Undo2 />
          申請を取り下げ
        </ActionButton>
      )}
      {canApproveInspection(inspection, user) && (
        <>
          <ActionButton
            action={rejectInspectionAction}
            input={target}
            success="検査を差し戻しました"
            dialog={{
              title: "検査を差し戻す",
              description: "申請者に理由を通知し、作成中に戻します。",
              confirmLabel: "差し戻す",
              fields: [{ name: "reason", label: "差し戻しの理由", type: "textarea", required: true }],
            }}
          >
            <X />
            差し戻す
          </ActionButton>
          {type === "FINAL" ? (
            // 使った部材を確かめてから、承認と同時に完成にする
            <Button asChild>
              <Link href={`/production-orders/${inspection.productionOrderId}/complete`}>
                <PackageCheck />
                完成を登録
              </Link>
            </Button>
          ) : (
            <ActionButton
              action={approveInspectionAction}
              input={target}
              variant="default"
              success="検査を承認しました"
              dialog={{
                title: "検査を承認しますか?",
                description: inspection.defectQuantity.gt(0)
                  ? APPROVE_DESCRIPTIONS[type]
                  : "不合格はないため、在庫や工程の数量は変わりません。",
                confirmLabel: "承認する",
              }}
            >
              <Check />
              承認
            </ActionButton>
          )}
        </>
      )}
    </>
  );
}
