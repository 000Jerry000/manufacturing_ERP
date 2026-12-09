import {
  Ban,
  CircleStop,
  ClipboardCheck,
  PackageCheck,
  PackageMinus,
  Pencil,
  Play,
  RotateCcw,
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
  releaseProductionOrderAction,
  unreleaseProductionOrderAction,
} from "@/features/production/actions";
import type { ProductionOrderDetail } from "@/features/production/queries";
import type { InspectionStatus } from "@/generated/prisma/enums";
import type { CurrentUser } from "@/server/auth/session";

/** 部材を出し入れできる状態と権限 */
export const canMoveMaterials = (order: Pick<ProductionOrderDetail, "status">, user: CurrentUser) =>
  ["RELEASED", "IN_PROGRESS", "INSPECTION"].includes(order.status) &&
  (user.permissions.has("workLogs.edit") || user.permissions.has("inventory.edit"));

type ProductionOrderActionsProps = {
  order: ProductionOrderDetail;
  user: CurrentUser;
  /** 取り消していない最終検査 */
  finalInspection: { id: string; status: InspectionStatus; requestedById: string | null } | undefined;
};

export function ProductionOrderActions({ order, user, finalInspection }: ProductionOrderActionsProps) {
  const { id, status, version } = order;
  const target = { id, version };
  const canPlan = user.permissions.has("productionPlans.edit");
  const canRelease = user.permissions.has("productionOrders.approve");
  const isUntouched =
    order.materials.every((line) => line.issuedQuantity.isZero()) &&
    order.operations.every((row) => row.status === "PENDING" && row.purchaseOrderLines.length === 0);

  return (
    <>
      <PdfLink href={`/production-orders/${id}/pdf`}>製造指示書</PdfLink>
      {canPlan && isUntouched && (status === "PLANNED" || status === "RELEASED") && (
        <ActionButton
          action={cancelProductionOrderAction}
          input={target}
          success="取り消しました"
          dialog={{
            title: status === "PLANNED" ? "生産計画を取り消す" : "製造指示を取り消す",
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
      {user.permissions.has("productionOrders.edit") && status !== "COMPLETED" && status !== "CANCELLED" && (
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
            計画を変更
          </Link>
        </Button>
      )}
      {canRelease && status === "PLANNED" && (
        <ActionButton
          action={releaseProductionOrderAction}
          input={target}
          variant="default"
          success="製造指示を発行しました"
          dialog={{
            title: "製造指示を発行しますか?",
            description: "現場の作業者に通知し、材料を在庫から引き当てます。",
            confirmLabel: "発行する",
          }}
        >
          <Play />
          製造指示を発行
        </ActionButton>
      )}
      {canRelease && status === "RELEASED" && isUntouched && (
        <ActionButton
          action={unreleaseProductionOrderAction}
          input={target}
          success="計画に戻しました"
          dialog={{
            title: "計画に戻しますか?",
            description: "数量や日程を変更できるようになります。変更したら、もう一度発行してください。",
            confirmLabel: "計画に戻す",
          }}
        >
          <RotateCcw />
          計画に戻す
        </ActionButton>
      )}
      {canRelease && (status === "IN_PROGRESS" || status === "INSPECTION") && (
        <ActionButton
          action={abortProductionOrderAction}
          input={target}
          success="製造を中止しました"
          dialog={{
            title: "製造を中止する",
            description:
              "完成品を入庫せずに終わらせます。かかった原価は残ります。受注のための生産は、もう一度手配が必要になります。使わなかった部材は、先に倉庫へ戻してください。",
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
      {!finalInspection && status === "INSPECTION" && user.permissions.has("inspections.edit") && (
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
