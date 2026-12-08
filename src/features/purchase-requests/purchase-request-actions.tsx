import { Ban, Check, CircleStop, Pencil, Send, ShoppingCart, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { Button } from "@/components/ui/button";
import {
  approvePurchaseRequestAction,
  cancelPurchaseRequestAction,
  closePurchaseRequestAction,
  rejectPurchaseRequestAction,
  removePurchaseRequestAction,
  requestPurchaseRequestApprovalAction,
  withdrawPurchaseRequestAction,
} from "@/features/purchase-requests/actions";
import { type PurchaseRequestDetail, requestProgress } from "@/features/purchase-requests/queries";
import type { CurrentUser } from "@/server/auth/session";

export function PurchaseRequestActions({ request, user }: { request: PurchaseRequestDetail; user: CurrentUser }) {
  const { id, number, status, version } = request;
  const target = { id, version };
  const progress = requestProgress(request);
  const canEdit = user.permissions.has("purchaseRequests.edit");
  const canApprove =
    user.permissions.has("purchaseRequests.approve") && (user.isAdmin || request.requestedById !== user.id);

  return (
    <>
      {status === "DRAFT" && canEdit && (
        <>
          <ActionButton
            action={removePurchaseRequestAction}
            input={target}
            success="購買依頼を削除しました"
            redirectTo="/purchase-requests"
            dialog={{
              title: "購買依頼を削除しますか?",
              description: `購買依頼「${number}」を削除します。元に戻すことはできません。`,
              confirmLabel: "削除する",
              destructive: true,
            }}
          >
            <Trash2 />
            削除
          </ActionButton>
          <Button variant="outline" asChild>
            <Link href={`/purchase-requests/${id}/edit`}>
              <Pencil />
              編集
            </Link>
          </Button>
          <ActionButton
            action={requestPurchaseRequestApprovalAction}
            input={target}
            variant="default"
            success="承認を申請しました"
          >
            <Send />
            承認を申請
          </ActionButton>
        </>
      )}
      {["PENDING", "WAITING"].includes(progress) && canEdit && (
        <ActionButton
          action={cancelPurchaseRequestAction}
          input={target}
          success="購買依頼を取り消しました"
          dialog={{
            title: "購買依頼を取り消す",
            description: "取り消した購買依頼は元に戻せません。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          依頼取消
        </ActionButton>
      )}
      {status === "PENDING" && canEdit && (
        <ActionButton action={withdrawPurchaseRequestAction} input={target} success="申請を取り下げました">
          <Undo2 />
          申請を取り下げ
        </ActionButton>
      )}
      {status === "PENDING" && canApprove && (
        <>
          <ActionButton
            action={rejectPurchaseRequestAction}
            input={target}
            success="購買依頼を差し戻しました"
            dialog={{
              title: "購買依頼を差し戻す",
              description: "申請者に理由を通知し、作成中に戻します。",
              confirmLabel: "差し戻す",
              fields: [{ name: "reason", label: "差し戻しの理由", type: "textarea", required: true }],
            }}
          >
            <X />
            差し戻す
          </ActionButton>
          <ActionButton
            action={approvePurchaseRequestAction}
            input={target}
            variant="default"
            success="購買依頼を承認しました"
          >
            <Check />
            承認する
          </ActionButton>
        </>
      )}
      {progress === "PARTIAL" && canEdit && (
        <ActionButton
          action={closePurchaseRequestAction}
          input={target}
          success="残りの明細を打ち切りました"
          dialog={{
            title: "残りの明細を打ち切る",
            description: "まだ発注していない明細を、発注しないことにします。",
            confirmLabel: "打ち切る",
            fields: [{ name: "reason", label: "打ち切りの理由", type: "textarea", required: true }],
          }}
        >
          <CircleStop />
          残りを打ち切り
        </ActionButton>
      )}
      {["WAITING", "PARTIAL"].includes(progress) && user.permissions.has("purchaseOrders.edit") && (
        <Button asChild>
          <Link href={`/purchase-requests/waiting?q=${number}`}>
            <ShoppingCart />
            発注する
          </Link>
        </Button>
      )}
    </>
  );
}
