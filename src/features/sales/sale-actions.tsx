import { Ban, CircleCheck, Plus, ReceiptText, Tag, Undo2 } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { Button } from "@/components/ui/button";
import {
  acceptShipmentAction,
  cancelAcceptanceAction,
  cancelAdjustmentAction,
  createSalesChargeAction,
  createSalesDiscountAction,
} from "@/features/sales/actions";
import { type SaleDetail, saleStatusOf } from "@/features/sales/queries";
import { SALE_TYPE_LABELS } from "@/features/sales/schema";
import { businessToday } from "@/lib/format";
import { taxRateLabel } from "@/lib/money";

export function AcceptShipmentButton({
  shipment,
  size,
}: {
  shipment: { id: string; version: number; number: string };
  size?: "sm";
}) {
  return (
    <ActionButton
      action={acceptShipmentAction}
      input={{ id: shipment.id, version: shipment.version }}
      size={size}
      variant="default"
      success="検収を登録しました"
      dialog={{
        title: "検収を登録する",
        description: `出荷「${shipment.number}」を、検収日の売上として計上します。`,
        confirmLabel: "登録する",
        fields: [{ name: "acceptedOn", label: "検収日", type: "date", required: true, defaultValue: businessToday() }],
      }}
    >
      <CircleCheck />
      検収を登録
    </ActionButton>
  );
}

/** 呼び出し側で sales.edit を確認してから使う */
export function SaleActions({ sale }: { sale: SaleDetail }) {
  const status = saleStatusOf(sale);
  if (status === "REVERSED") return null;
  if (sale.type !== "SALE") {
    const kind = SALE_TYPE_LABELS[sale.type];
    return status === "UNBILLED" ? (
      <ActionButton
        action={cancelAdjustmentAction}
        input={{ id: sale.id }}
        success={`${kind}を取り消しました`}
        dialog={{
          title: `${kind}を取り消す`,
          description: `金額を反対にした記録で打ち消します。${sale.type === "RETURN" ? "在庫に戻した分も、元に戻します。" : ""}`,
          confirmLabel: "取り消す",
          destructive: true,
          fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
        }}
      >
        <Ban />
        {kind}取消
      </ActionButton>
    ) : null;
  }
  const rates = [...new Set(sale.lines.map((line) => line.taxRate))].toSorted((a, b) => b - a);
  return (
    <>
      {sale.shipment?.recognition === "ACCEPTANCE" && status === "UNBILLED" && (
        <ActionButton
          action={cancelAcceptanceAction}
          input={{ id: sale.shipment!.id, version: sale.shipment!.version }}
          success="検収を取り消しました"
          dialog={{
            title: "検収を取り消す",
            description: "計上した売上を打ち消し、出荷を検収待ちに戻します。",
            confirmLabel: "取り消す",
            destructive: true,
            fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
          }}
        >
          <Ban />
          検収取消
        </ActionButton>
      )}
      <ActionButton
        action={createSalesDiscountAction}
        input={{ originalId: sale.id }}
        success="値引を登録しました"
        dialog={{
          title: "値引を登録する",
          description: "次の請求から差し引きます。",
          confirmLabel: "登録する",
          fields: [
            { name: "salesDate", label: "値引日", type: "date", required: true, defaultValue: businessToday() },
            { name: "amount", label: "値引額(税抜)", type: "decimal", required: true, suffix: "円" },
            {
              name: "taxRate",
              label: "税率",
              type: "select",
              required: true,
              defaultValue: String(rates[0]),
              options: rates.map((rate) => ({ value: String(rate), label: taxRateLabel(rate) })),
            },
            { name: "reason", label: "理由", type: "textarea", required: true },
          ],
        }}
      >
        <Tag />
        値引を登録
      </ActionButton>
      <ActionButton
        action={createSalesChargeAction}
        input={{ salesOrderId: sale.salesOrderId, originalId: sale.id, quantity: "1", unit: "式" }}
        variant="outline"
        success="増額を登録しました"
        dialog={{
          title: "増額を登録する",
          description: "仮単価からの訂正などで、売上を増やします。次の請求に含めます。",
          confirmLabel: "登録する",
          fields: [
            { name: "salesDate", label: "計上日", type: "date", required: true, defaultValue: businessToday() },
            { name: "name", label: "品名", required: true, defaultValue: `単価訂正(${sale.number} 分)` },
            { name: "unitPrice", label: "増額(税抜)", type: "decimal", required: true, suffix: "円" },
            {
              name: "taxRate",
              label: "税率",
              type: "select",
              required: true,
              defaultValue: String(rates[0]),
              options: rates.map((rate) => ({ value: String(rate), label: taxRateLabel(rate) })),
            },
            { name: "reason", label: "理由", type: "textarea", required: true },
          ],
        }}
      >
        <Plus />
        増額を登録
      </ActionButton>
      <Button variant="outline" asChild>
        <Link href={`/sales/${sale.id}/return`}>
          <Undo2 />
          返品を登録
        </Link>
      </Button>
    </>
  );
}

/** 受注に付けて、型代・送料・設計費など、出荷によらない売上を請求する。呼び出し側で sales.edit を確認する */
export function SalesChargeButton({ salesOrderId }: { salesOrderId: string }) {
  return (
    <ActionButton
      action={createSalesChargeAction}
      input={{ salesOrderId, originalId: "" }}
      variant="outline"
      success="追加請求を登録しました"
      dialog={{
        title: "追加請求を登録する",
        description: "型代・治具代・送料・設計費など、出荷によらない売上を計上します。次の請求に含めます。",
        confirmLabel: "登録する",
        fields: [
          { name: "salesDate", label: "計上日", type: "date", required: true, defaultValue: businessToday() },
          { name: "name", label: "品名", required: true, hint: "例: 金型代、梱包・運賃" },
          { name: "quantity", label: "数量", type: "decimal", required: true, defaultValue: "1" },
          { name: "unit", label: "単位", required: true, defaultValue: "式" },
          { name: "unitPrice", label: "単価(税抜)", type: "decimal", required: true, suffix: "円" },
          {
            name: "taxRate",
            label: "税率",
            type: "select",
            required: true,
            defaultValue: "10",
            options: [10, 8, 0].map((rate) => ({ value: String(rate), label: taxRateLabel(rate) })),
          },
          { name: "reason", label: "理由", type: "textarea", required: true },
        ],
      }}
    >
      <ReceiptText />
      追加請求
    </ActionButton>
  );
}
