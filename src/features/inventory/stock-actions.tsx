import { ArrowLeftRight, SlidersHorizontal } from "lucide-react";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { adjustStockAction, transferStockAction } from "@/features/inventory/actions";
import { NOT_SELECTED } from "@/lib/fields";

type StockActionsProps = {
  itemId: string;
  unit: string;
  /** 在庫のある倉庫。先頭を初期値にする */
  stocked: { value: string; label: string }[];
  warehouses: { value: string; label: string }[];
  /** 在庫のあるロット。ロットで管理しない材料では null */
  lots: { value: string; label: string }[] | null;
  today: string;
};

const lotField = (lots: StockActionsProps["lots"], automatic: string): ActionField[] =>
  lots
    ? [
        {
          name: "lotId",
          label: "ロット",
          type: "select",
          defaultValue: NOT_SELECTED,
          options: [{ value: NOT_SELECTED, label: automatic }, ...lots],
        },
      ]
    : [];

export function StockActions({ itemId, unit, stocked, warehouses, lots, today }: StockActionsProps) {
  const from = stocked[0]?.value;
  const other = warehouses.find((row) => row.value !== from)?.value;
  return (
    <>
      {from && other && (
        <ActionButton
          action={transferStockAction}
          input={{ itemId }}
          success="倉庫間の移動を登録しました"
          dialog={{
            title: "倉庫間の移動",
            confirmLabel: "移動を登録",
            fields: [
              {
                name: "fromWarehouseId",
                label: "移動元の倉庫",
                type: "select",
                required: true,
                options: stocked,
                defaultValue: from,
              },
              {
                name: "toWarehouseId",
                label: "移動先の倉庫",
                type: "select",
                required: true,
                options: warehouses,
                defaultValue: other,
              },
              ...lotField(lots, "自動(製造日の古い順)"),
              { name: "quantity", label: "数量", type: "decimal", required: true, suffix: unit },
              { name: "movedOn", label: "日付", type: "date", required: true, defaultValue: today },
              { name: "reason", label: "理由", required: true },
            ],
          }}
        >
          <ArrowLeftRight />
          倉庫間の移動
        </ActionButton>
      )}
      <ActionButton
        action={adjustStockAction}
        input={{ itemId }}
        success="在庫を調整しました"
        dialog={{
          title: "在庫の調整",
          description: "廃棄や社内使用、記録もれなどを直すときに使います。登録後は変更できません。",
          confirmLabel: "調整を登録",
          fields: [
            {
              name: "direction",
              label: "増減",
              type: "select",
              required: true,
              defaultValue: "OUT",
              options: [
                { value: "OUT", label: "減らす(廃棄・社内使用など)" },
                { value: "IN", label: "増やす(記録もれなど)" },
              ],
            },
            {
              name: "warehouseId",
              label: "倉庫",
              type: "select",
              required: true,
              options: warehouses,
              defaultValue: from ?? warehouses[0]?.value,
            },
            ...lotField(lots, "自動(減らすときは古い順、増やすときは新しいロット)"),
            { name: "quantity", label: "数量", type: "decimal", required: true, suffix: unit },
            { name: "movedOn", label: "日付", type: "date", required: true, defaultValue: today },
            { name: "reason", label: "理由", required: true },
          ],
        }}
      >
        <SlidersHorizontal />
        在庫を調整
      </ActionButton>
    </>
  );
}
