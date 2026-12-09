import { Ban, Check, CircleStop, Pencil, RotateCcw, Trash2, Truck, Undo2, X } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import { Button } from "@/components/ui/button";
import { canViewSalesPrice } from "@/features/items/access";
import {
  approveSalesOrderAction,
  cancelSalesOrderAction,
  closeSalesOrderAction,
  confirmSalesOrderAction,
  rejectSalesOrderAction,
  removeSalesOrderAction,
  reopenSalesOrderAction,
  withdrawSalesOrderAction,
} from "@/features/sales-orders/actions";
import type { SalesOrderDetail } from "@/features/sales-orders/queries";
import { SalesChargeButton } from "@/features/sales/sale-actions";
import type { CurrentUser } from "@/server/auth/session";

export function SalesOrderActions({ order, user }: { order: SalesOrderDetail; user: CurrentUser }) {
  const { id, number, status, version } = order;
  const target = { id, version };
  const canEdit = user.permissions.has("salesOrders.edit");
  const canApprove =
    user.permissions.has("salesOrders.approve") && (user.isAdmin || order.requestedById !== user.id);
  const isStarted = order.lines.some((line) => !line.shippedQuantity.isZero());

  return (
    <>
      {canViewSalesPrice(user.permissions) && <PdfLink href={`/sales-orders/${id}/pdf`}>注文請書</PdfLink>}
      {["CONFIRMED", "COMPLETED"].includes(status) && user.permissions.has("sales.edit") && (
        <SalesChargeButton salesOrderId={id} />
      )}
      {["DRAFT", "PENDING", "CONFIRMED"].includes(status) && canEdit && !isStarted && (
        <ActionButton
          action={cancelSalesOrderAction}
          input={target}
          success="受注を取り消しました"
          dialog={{
            title: "受注を取り消す",
            description:
              "取り消した受注は元に戻せません。見積から登録した場合、見積は提出済に戻ります。完成した製品は、ほかの受注に使える在庫として残ります。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          受注取消
        </ActionButton>
      )}
      {status === "DRAFT" && canEdit && (
        <>
          <ActionButton
            action={removeSalesOrderAction}
            input={target}
            success="受注を削除しました"
            redirectTo="/sales-orders"
            dialog={{
              title: "受注を削除しますか?",
              description: `受注「${number}」を削除します。誤って登録した場合に使ってください。元に戻すことはできません。`,
              confirmLabel: "削除する",
              destructive: true,
            }}
          >
            <Trash2 />
            削除
          </ActionButton>
          <Button variant="outline" asChild>
            <Link href={`/sales-orders/${id}/edit`}>
              <Pencil />
              編集
            </Link>
          </Button>
          <ActionButton
            action={confirmSalesOrderAction}
            input={target}
            variant="default"
            success="受注を確定しました"
          >
            <Check />
            受注を確定
          </ActionButton>
        </>
      )}
      {status === "PENDING" && canEdit && (
        <ActionButton action={withdrawSalesOrderAction} input={target} success="申請を取り下げました">
          <Undo2 />
          申請を取り下げ
        </ActionButton>
      )}
      {status === "PENDING" && canApprove && (
        <>
          <ActionButton
            action={rejectSalesOrderAction}
            input={target}
            success="受注を差し戻しました"
            dialog={{
              title: "受注を差し戻す",
              description: "申請者に理由を通知し、未確定に戻します。",
              confirmLabel: "差し戻す",
              fields: [{ name: "reason", label: "差し戻しの理由", type: "textarea", required: true }],
            }}
          >
            <X />
            差し戻す
          </ActionButton>
          <ActionButton
            action={approveSalesOrderAction}
            input={target}
            variant="default"
            success="受注を承認し、確定しました"
          >
            <Check />
            承認して確定
          </ActionButton>
        </>
      )}
      {status === "CONFIRMED" && canEdit && !isStarted && (
        <ActionButton
          action={reopenSalesOrderAction}
          input={target}
          success="受注を未確定に戻しました"
          dialog={{
            title: "受注を未確定に戻しますか?",
            description: "数量や納期を変更できるようになります。変更したら、もう一度確定してください。",
            confirmLabel: "未確定に戻す",
          }}
        >
          <RotateCcw />
          未確定に戻す
        </ActionButton>
      )}
      {status === "CONFIRMED" && canEdit && isStarted && (
        <ActionButton
          action={closeSalesOrderAction}
          input={target}
          success="受注を完了にしました"
          dialog={{
            title: "残りの出荷を打ち切る",
            description: "出荷していない分を受注残から除き、受注を完了にします。出荷を取り消すと、元に戻ります。",
            confirmLabel: "打ち切る",
            destructive: true,
            fields: [{ name: "reason", label: "打ち切りの理由", type: "textarea", required: true }],
          }}
        >
          <CircleStop />
          残りを打ち切る
        </ActionButton>
      )}
      {status === "CONFIRMED" && user.permissions.has("shipments.edit") && (
        <Button asChild>
          <Link href={`/shipments/new?order=${id}`}>
            <Truck />
            出荷を登録
          </Link>
        </Button>
      )}
    </>
  );
}
