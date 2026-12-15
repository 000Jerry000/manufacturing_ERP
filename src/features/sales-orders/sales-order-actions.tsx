import { Ban, Check, CircleStop, ClipboardList, JapaneseYen, Pencil, RotateCcw, Trash2, Truck, Undo2, X } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import { Button } from "@/components/ui/button";
import { canViewSalesPrice } from "@/features/items/access";
import { createOrderInstructionsAction } from "@/features/production/actions";
import { unplannedQuantity } from "@/features/production/queries";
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
import { saleableOf } from "@/features/sales-orders/progress";
import type { SalesOrderDetail } from "@/features/sales-orders/queries";
import { SalesChargeButton } from "@/features/sales/sale-actions";
import { recordOrderSaleAction } from "@/features/shipments/actions";
import { businessToday } from "@/lib/format";
import type { CurrentUser } from "@/server/auth/session";

export function SalesOrderActions({ order, user }: { order: SalesOrderDetail; user: CurrentUser }) {
  const { id, number, status, version, linksInventory } = order;
  const target = { id, version };
  const canEdit = user.permissions.has("salesOrders.edit");
  const canApprove =
    user.permissions.has("salesOrders.approve") && (user.isAdmin || order.requestedById !== user.id);
  const isStarted = order.lines.some((line) => !line.shippedQuantity.isZero());

  const canRelease = user.permissions.has("productionOrders.approve");
  // 見積で工程を計算した明細と、在庫と連動しない受注では、計画を経ずに指示書を作る
  const unplanned = order.lines.filter(
    (line) => unplannedQuantity(line).gt(0) && (!linksInventory || line.quotationLine?.processes.length),
  );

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
            title: linksInventory ? "残りの出荷を打ち切る" : "残りを打ち切る",
            description: linksInventory
              ? "出荷していない分を受注残から除き、受注を完了にします。出荷を取り消すと、元に戻ります。"
              : "売上にしていない分を受注残から除き、受注を完了にします。売上を取り消すと、元に戻ります。",
            confirmLabel: "打ち切る",
            destructive: true,
            fields: [{ name: "reason", label: "打ち切りの理由", type: "textarea", required: true }],
          }}
        >
          <CircleStop />
          残りを打ち切る
        </ActionButton>
      )}
      {status === "CONFIRMED" && unplanned.length > 0 && user.permissions.has("productionPlans.edit") && (
        <ActionButton
          action={createOrderInstructionsAction}
          input={{ id, release: canRelease }}
          variant="default"
          success={canRelease ? "指示書を発行しました" : "指示書を作成しました"}
          dialog={{
            title: canRelease ? "指示書を発行しますか?" : "指示書を作成しますか?",
            description: `未手配の${unplanned.length}行について、見積の工程(外注を含む)を写した指示書を作ります。工程のない明細では、製品に登録した工程を使います。日程は、今日から始める予定で計算します。`,
            confirmLabel: canRelease ? "発行する" : "作成する",
          }}
        >
          <ClipboardList />
          {canRelease ? "指示書をまとめて発行" : "指示書をまとめて作成"}
        </ActionButton>
      )}
      {status === "CONFIRMED" &&
        !linksInventory &&
        user.permissions.has("shipments.edit") &&
        order.lines.some((line) => saleableOf(line).gt(0)) && (
          <ActionButton
            action={recordOrderSaleAction}
            input={target}
            variant="default"
            success="売上を計上しました"
            dialog={{
              title: "売上を計上する",
              description:
                "完成した製品のうち、まだ売上にしていない分を計上します。計上した売上は、請求の画面から請求書にできます。",
              confirmLabel: "計上する",
              fields: [
                { name: "salesDate", label: "計上日", type: "date", required: true, defaultValue: businessToday() },
              ],
            }}
          >
            <JapaneseYen />
            売上を計上
          </ActionButton>
        )}
      {status === "CONFIRMED" && linksInventory && user.permissions.has("shipments.edit") && (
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
