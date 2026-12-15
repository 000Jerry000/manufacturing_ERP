import { Ban, Check, CircleStop, PackagePlus, Pencil, Send, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import { Button } from "@/components/ui/button";
import { canViewMaterialCost } from "@/features/items/access";
import {
  approvePurchaseOrderAction,
  cancelPurchaseOrderAction,
  closePurchaseOrderAction,
  placePurchaseOrderAction,
  rejectPurchaseOrderAction,
  removePurchaseOrderAction,
  requestPurchaseOrderApprovalAction,
  withdrawPurchaseOrderAction,
} from "@/features/purchase-orders/actions";
import { type PurchaseOrderDetail, hasReceived } from "@/features/purchase-orders/queries";
import { PURCHASE_ORDER_DOCUMENTS } from "@/features/purchase-orders/schema";
import type { CurrentUser } from "@/server/auth/session";

type PurchaseOrderActionsProps = {
  order: PurchaseOrderDetail;
  user: CurrentUser;
  /** false では、承認を経ずに発注する */
  requiresApproval: boolean;
};

export function PurchaseOrderActions({ order, user, requiresApproval }: PurchaseOrderActionsProps) {
  const { id, number, status, version } = order;
  const target = { id, version };
  const canEdit = user.permissions.has("purchaseOrders.edit");
  const canApprove =
    user.permissions.has("purchaseOrders.approve") && (user.isAdmin || order.requestedById !== user.id);
  const isReceived = hasReceived(order);

  return (
    <>
      {canViewMaterialCost(user.permissions) && (
        <PdfLink href={`/purchase-orders/${id}/pdf`}>{PURCHASE_ORDER_DOCUMENTS[order.type]}</PdfLink>
      )}
      {status === "DRAFT" && canEdit && (
        <>
          <ActionButton
            action={removePurchaseOrderAction}
            input={target}
            success="発注を削除しました"
            redirectTo="/purchase-orders"
            dialog={{
              title: "発注を削除しますか?",
              description: `発注「${number}」を削除します。元に戻すことはできません。`,
              confirmLabel: "削除する",
              destructive: true,
            }}
          >
            <Trash2 />
            削除
          </ActionButton>
          <Button variant="outline" asChild>
            <Link href={`/purchase-orders/${id}/edit`}>
              <Pencil />
              編集
            </Link>
          </Button>
          {requiresApproval ? (
            <ActionButton
              action={requestPurchaseOrderApprovalAction}
              input={target}
              variant="default"
              success="承認を申請しました"
            >
              <Send />
              承認を申請
            </ActionButton>
          ) : (
            <ActionButton
              action={placePurchaseOrderAction}
              input={target}
              variant="default"
              success="発注済にしました"
              dialog={{
                title: "発注を確定しますか?",
                description: `「${PURCHASE_ORDER_DOCUMENTS[order.type]}」を印刷して、${order.type === "SUBCONTRACT" ? "外注先" : "仕入先"}へ送ってください。確定したあとは、内容を変更できません。`,
                confirmLabel: "確定する",
              }}
            >
              <Check />
              発注を確定
            </ActionButton>
          )}
        </>
      )}
      {["PENDING", "ORDERED"].includes(status) && canEdit && !isReceived && (
        <ActionButton
          action={cancelPurchaseOrderAction}
          input={target}
          success="発注を取り消しました"
          dialog={{
            title: "発注を取り消す",
            description:
              status === "ORDERED"
                ? "仕入先へ連絡したうえで取り消してください。取り消した発注は元に戻せません。"
                : "取り消した発注は元に戻せません。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          発注取消
        </ActionButton>
      )}
      {status === "PENDING" && canEdit && (
        <ActionButton action={withdrawPurchaseOrderAction} input={target} success="申請を取り下げました">
          <Undo2 />
          申請を取り下げ
        </ActionButton>
      )}
      {status === "PENDING" && canApprove && (
        <>
          <ActionButton
            action={rejectPurchaseOrderAction}
            input={target}
            success="発注を差し戻しました"
            dialog={{
              title: "発注を差し戻す",
              description: "申請者に理由を通知し、作成中に戻します。",
              confirmLabel: "差し戻す",
              fields: [{ name: "reason", label: "差し戻しの理由", type: "textarea", required: true }],
            }}
          >
            <X />
            差し戻す
          </ActionButton>
          <ActionButton
            action={approvePurchaseOrderAction}
            input={target}
            variant="default"
            success="発注を承認しました"
          >
            <Check />
            承認する
          </ActionButton>
        </>
      )}
      {status === "ORDERED" && canEdit && isReceived && (
        <ActionButton
          action={closePurchaseOrderAction}
          input={target}
          success="発注を打ち切りました"
          dialog={{
            title: "残りの入荷を打ち切る",
            description:
              order.type === "SUBCONTRACT"
                ? "戻ってこない分を不良として記録し、外注工程を完了します。"
                : "まだ届いていない分を発注残から外し、入荷完了にします。",
            confirmLabel: "打ち切る",
            fields: [{ name: "reason", label: "打ち切りの理由", type: "textarea", required: true }],
          }}
        >
          <CircleStop />
          残りを打ち切り
        </ActionButton>
      )}
      {status === "ORDERED" && user.permissions.has("goodsReceipts.edit") && (
        <Button asChild>
          <Link href={`/goods-receipts/new?order=${id}`}>
            <PackagePlus />
            入荷を登録
          </Link>
        </Button>
      )}
    </>
  );
}
