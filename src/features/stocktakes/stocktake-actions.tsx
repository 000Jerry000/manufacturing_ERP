import { Ban, Check, Send, Undo2, X } from "lucide-react";
import { ActionButton } from "@/components/common/action-button";
import { PdfLink } from "@/components/common/pdf-link";
import {
  approveStocktakeAction,
  cancelStocktakeAction,
  rejectStocktakeAction,
  requestStocktakeApprovalAction,
  withdrawStocktakeAction,
} from "@/features/stocktakes/actions";
import type { StocktakeDetail } from "@/features/stocktakes/queries";
import type { CurrentUser } from "@/server/auth/session";

export function StocktakeActions({ stocktake, user }: { stocktake: StocktakeDetail; user: CurrentUser }) {
  const { id, status, version } = stocktake;
  const target = { id, version };
  const canEdit = user.permissions.has("stocktakes.edit");
  const canApprove =
    user.permissions.has("stocktakes.approve") && (user.isAdmin || stocktake.requestedById !== user.id);

  return (
    <>
      <PdfLink href={`/stocktakes/${id}/pdf`}>{status === "COUNTING" ? "棚卸表" : "棚卸報告書"}</PdfLink>
      {(status === "COUNTING" || status === "PENDING") && canEdit && (
        <ActionButton
          action={cancelStocktakeAction}
          input={target}
          success="棚卸を取り消しました"
          dialog={{
            title: "棚卸を取り消す",
            description: "入力した実棚数は在庫に反映されません。取り消した棚卸は元に戻せません。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          棚卸取消
        </ActionButton>
      )}
      {status === "COUNTING" && canEdit && (
        <ActionButton
          action={requestStocktakeApprovalAction}
          input={target}
          variant="default"
          success="承認を申請しました"
          dialog={{
            title: "棚卸の承認を申請しますか?",
            description: "保存した実棚数で申請します。申請すると、承認されるか取り下げるまで入力できません。",
            confirmLabel: "申請する",
          }}
        >
          <Send />
          承認を申請
        </ActionButton>
      )}
      {status === "PENDING" && canEdit && (
        <ActionButton action={withdrawStocktakeAction} input={target} success="申請を取り下げました">
          <Undo2 />
          申請を取り下げ
        </ActionButton>
      )}
      {status === "PENDING" && canApprove && (
        <>
          <ActionButton
            action={rejectStocktakeAction}
            input={target}
            success="棚卸を差し戻しました"
            dialog={{
              title: "棚卸を差し戻す",
              description: "申請者に理由を通知し、実棚数を直せるようにします。",
              confirmLabel: "差し戻す",
              fields: [{ name: "reason", label: "差し戻しの理由", type: "textarea", required: true }],
            }}
          >
            <X />
            差し戻す
          </ActionButton>
          <ActionButton
            action={approveStocktakeAction}
            input={target}
            variant="default"
            success="棚卸を承認し、差異を在庫に反映しました"
            dialog={{
              title: "棚卸を承認しますか?",
              description: "差異を在庫に反映します。承認した棚卸は取り消せません。",
              confirmLabel: "承認する",
            }}
          >
            <Check />
            承認
          </ActionButton>
        </>
      )}
    </>
  );
}
