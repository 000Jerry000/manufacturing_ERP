import { Ban, Check, Pencil, RotateCcw, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import { Button } from "@/components/ui/button";
import { canViewSalesPrice } from "@/features/items/access";
import {
  approveSalesOrderAction,
  cancelSalesOrderAction,
  confirmSalesOrderAction,
  rejectSalesOrderAction,
  removeSalesOrderAction,
  reopenSalesOrderAction,
  withdrawSalesOrderAction,
} from "@/features/sales-orders/actions";
import type { SalesOrderDetail } from "@/features/sales-orders/queries";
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
      {["DRAFT", "PENDING", "CONFIRMED"].includes(status) && canEdit && !isStarted && (
        <ActionButton
          action={cancelSalesOrderAction}
          input={target}
          success="受注を取り消しました"
          dialog={{
            title: "受注を取り消す",
            description: "取り消した受注は元に戻せません。見積から登録した場合、見積は提出済に戻ります。",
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
    </>
  );
}
