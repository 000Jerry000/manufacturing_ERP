import {
  Ban,
  CircleCheck,
  CircleStop,
  ClipboardCheck,
  PackageCheck,
  PackageMinus,
  Pencil,
  Play,
  RotateCcw,
  ShoppingCart,
  Undo2,
  UserCog,
} from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import { Button } from "@/components/ui/button";
import { canApproveInspection } from "@/features/inspections/access";
import {
  abortProductionOrderAction,
  cancelProductionOrderAction,
  finishProductionOrderAction,
  releaseProductionOrderAction,
  reopenProductionOrderAction,
  unreleaseProductionOrderAction,
} from "@/features/production/actions";
import type { ProductionOrderDetail } from "@/features/production/queries";
import type { InspectionStatus } from "@/generated/prisma/enums";
import type { CurrentUser } from "@/server/auth/session";

/** 部材を出し入れできる状態と権限。在庫と連動しない指示書では、出し入れを記録しない */
export const canMoveMaterials = (
  order: Pick<ProductionOrderDetail, "status" | "linksInventory">,
  user: CurrentUser,
) =>
  order.linksInventory &&
  ["RELEASED", "IN_PROGRESS", "INSPECTION"].includes(order.status) &&
  (user.permissions.has("workLogs.edit") || user.permissions.has("inventory.edit"));

type ProductionOrderActionsProps = {
  order: ProductionOrderDetail;
  user: CurrentUser;
  /** 取り消していない最終検査 */
  finalInspection: { id: string; status: InspectionStatus; requestedById: string | null } | undefined;
  /** 最後の工程が終わったら、最終検査をせずに完成にする指示書か */
  skipsInspection: boolean;
};

export function ProductionOrderActions({
  order,
  user,
  finalInspection,
  skipsInspection,
}: ProductionOrderActionsProps) {
  const { id, status, version, linksInventory, hasOwnSteps } = order;
  const target = { id, version };
  const canPlan = user.permissions.has("productionPlans.edit");
  const canEdit = user.permissions.has("productionOrders.edit");
  const canRelease = user.permissions.has("productionOrders.approve");
  const isUntouched =
    order.materials.every((line) => line.issuedQuantity.isZero()) &&
    order.operations.every((row) => row.status === "PENDING" && row.purchaseOrderLines.length === 0);

  return (
    <>
      <PdfLink href={`/production-orders/${id}/pdf`}>指示書</PdfLink>
      {canPlan && isUntouched && (status === "PLANNED" || status === "RELEASED") && (
        <ActionButton
          action={cancelProductionOrderAction}
          input={target}
          success="取り消しました"
          dialog={{
            title: status === "PLANNED" && !hasOwnSteps ? "生産計画を取り消す" : "指示書を取り消す",
            description: "取り消すと元に戻せません。受注のための生産は、もう一度手配が必要になります。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          取消
        </ActionButton>
      )}
      {canEdit && status !== "COMPLETED" && status !== "CANCELLED" && (
        <Button variant="outline" asChild>
          <Link href={`/production-orders/${id}/assign`}>
            <UserCog />
            担当を変更
          </Link>
        </Button>
      )}
      {canPlan && status === "PLANNED" && (
        <Button variant="outline" asChild>
          <Link href={`/production-orders/${id}/edit`}>
            <Pencil />
            {hasOwnSteps ? "指示書を変更" : "計画を変更"}
          </Link>
        </Button>
      )}
      {canRelease && status === "PLANNED" && (
        <ActionButton
          action={releaseProductionOrderAction}
          input={target}
          variant="default"
          success="指示書を発行しました"
          dialog={{
            title: "指示書を発行しますか?",
            description: linksInventory
              ? "現場の作業者に通知し、材料を在庫から引き当てます。"
              : "現場の作業者に通知します。発行すると、工数の入力と、外注の発注ができるようになります。",
            confirmLabel: "発行する",
          }}
        >
          <Play />
          指示書を発行
        </ActionButton>
      )}
      {canRelease && status === "RELEASED" && isUntouched && (
        <ActionButton
          action={unreleaseProductionOrderAction}
          input={target}
          success={hasOwnSteps ? "未発行に戻しました" : "計画に戻しました"}
          dialog={{
            title: hasOwnSteps ? "未発行に戻しますか?" : "計画に戻しますか?",
            description: "数量や日程を変更できるようになります。変更したら、もう一度発行してください。",
            confirmLabel: hasOwnSteps ? "未発行に戻す" : "計画に戻す",
          }}
        >
          <RotateCcw />
          {hasOwnSteps ? "未発行に戻す" : "計画に戻す"}
        </ActionButton>
      )}
      {canRelease && (status === "IN_PROGRESS" || status === "INSPECTION") && (
        <ActionButton
          action={abortProductionOrderAction}
          input={target}
          success="製造を中止しました"
          dialog={{
            title: "製造を中止する",
            description: `完成にせずに終わらせます。かかった原価は残ります。受注のための生産は、もう一度手配が必要になります。${linksInventory ? "使わなかった部材は、先に倉庫へ戻してください。" : ""}`,
            confirmLabel: "中止する",
            destructive: true,
            fields: [{ name: "reason", label: "中止の理由", type: "textarea", required: true }],
          }}
        >
          <CircleStop />
          製造を中止
        </ActionButton>
      )}
      {canMoveMaterials(order, user) && order.materials.length > 0 && (
        <Button variant="outline" asChild>
          <Link href={`/production-orders/${id}/materials`}>
            <PackageMinus />
            部材の出庫・戻し
          </Link>
        </Button>
      )}
      {["PLANNED", "RELEASED", "IN_PROGRESS"].includes(status) &&
        !linksInventory &&
        user.permissions.has("purchaseOrders.edit") && (
          <Button variant="outline" asChild>
            <Link href={`/purchase-orders/new?productionOrder=${id}`}>
              <ShoppingCart />
              材料・部品を発注
            </Link>
          </Button>
        )}
      {status === "COMPLETED" && !linksInventory && !finalInspection && canEdit && (
        <ActionButton
          action={reopenProductionOrderAction}
          input={target}
          success="完成を取り消しました"
          dialog={{
            title: "完成を取り消す",
            description: "実績を直せる状態に戻します。直したら、もう一度「完成にする」を押してください。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Undo2 />
          完成を取り消す
        </ActionButton>
      )}
      {!finalInspection && status === "INSPECTION" && skipsInspection && canEdit && (
        <ActionButton
          action={finishProductionOrderAction}
          input={target}
          variant="default"
          success="完成にしました"
        >
          <CircleCheck />
          完成にする
        </ActionButton>
      )}
      {!finalInspection && status === "INSPECTION" && !skipsInspection && user.permissions.has("inspections.edit") && (
        <Button asChild>
          <Link href={`/inspections/new?order=${id}`}>
            <ClipboardCheck />
            最終検査を登録
          </Link>
        </Button>
      )}
      {finalInspection && canApproveInspection(finalInspection, user) && (
        <Button asChild>
          <Link href={`/production-orders/${id}/complete`}>
            <PackageCheck />
            完成を登録
          </Link>
        </Button>
      )}
    </>
  );
}
