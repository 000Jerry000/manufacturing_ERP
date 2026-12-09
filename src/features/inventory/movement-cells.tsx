import { RelatedLink } from "@/components/common/detail-card";
import { Quantity } from "@/components/common/quantity";
import type { TableColumns } from "@/components/common/data-table";
import type { MovementRow } from "@/features/inventory/queries";
import { MOVEMENT_TYPE_LABELS } from "@/features/inventory/schema";
import { canViewStockCost } from "@/features/items/access";
import { formatDate, formatDecimal, formatYen } from "@/lib/format";
import type { Permission } from "@/lib/permissions";

/** 入庫は「+」を付け、出庫と見分けやすくする */
export function SignedQuantity({ value, unit }: { value: MovementRow["quantity"]; unit: string }) {
  return (
    <>
      {value.isPositive() && "+"}
      <Quantity value={value} unit={unit} />
    </>
  );
}

function MovementSource({ row, permissions }: { row: MovementRow; permissions: ReadonlySet<Permission> }) {
  const receipt = row.goodsReceiptLine?.goodsReceipt;
  if (receipt) {
    return (
      <RelatedLink href={`/goods-receipts/${receipt.id}`} allowed={permissions.has("goodsReceipts.view")}>
        {row.reason}
      </RelatedLink>
    );
  }
  if (row.purchaseReturnLine) {
    return (
      <RelatedLink
        href={`/goods-receipts/returns/${row.purchaseReturnLine.purchaseReturn.id}`}
        allowed={permissions.has("goodsReceipts.view")}
      >
        {row.reason}
      </RelatedLink>
    );
  }
  if (row.shipmentLine) {
    return (
      <RelatedLink href={`/shipments/${row.shipmentLine.shipment.id}`} allowed={permissions.has("shipments.view")}>
        {row.reason}
      </RelatedLink>
    );
  }
  if (row.saleLine) {
    return (
      <RelatedLink href={`/sales/${row.saleLine.sale.id}`} allowed={permissions.has("sales.view")}>
        {row.reason}
      </RelatedLink>
    );
  }
  if (row.stocktakeLine) {
    return (
      <RelatedLink href={`/stocktakes/${row.stocktakeLine.stocktakeId}`} allowed={permissions.has("stocktakes.view")}>
        {row.reason}
      </RelatedLink>
    );
  }
  if (row.inspection && !row.productionOrder) {
    return (
      <RelatedLink href={`/inspections/${row.inspection.id}`} allowed={permissions.has("inspections.view")}>
        {row.reason}
      </RelatedLink>
    );
  }
  if (row.productionOrder) {
    return (
      <RelatedLink
        href={`/production-orders/${row.productionOrder.id}`}
        allowed={permissions.has("productionOrders.view")}
      >
        {row.reason || row.productionOrder.number}
      </RelatedLink>
    );
  }
  return row.reason || "–";
}

/** 入出庫の一覧で共通の列。品目の画面では、品目の列を省く */
export function movementTableColumns(
  permissions: ReadonlySet<Permission>,
  options: { showItem?: boolean; showLot?: boolean },
): TableColumns<MovementRow> {
  const showCost = canViewStockCost(permissions, "MATERIAL") || canViewStockCost(permissions, "PRODUCT");
  const cost = (row: MovementRow, value: string) => (canViewStockCost(permissions, row.item.type) ? value : "–");
  return [
    { label: "日付", sortKey: "movedOn", value: (row) => formatDate(row.movedOn) },
    { label: "区分", value: (row) => MOVEMENT_TYPE_LABELS[row.type] + (row.reversesId ? "(取消)" : "") },
    options.showItem && {
      label: "品目",
      sortKey: "code",
      value: (row) => (
        <>
          <RelatedLink href={`/inventory/${row.item.id}`} allowed>
            <span className="mr-2 tabular-nums">{row.item.code}</span>
            {row.item.name}
          </RelatedLink>
          {options.showLot && row.lot && (
            <span className="block text-xs">
              ロット{" "}
              <RelatedLink href={`/inventory/lots/${row.lot.id}`} allowed>
                {row.lot.number}
              </RelatedLink>
            </span>
          )}
        </>
      ),
    },
    options.showLot && !options.showItem && {
      label: "ロット番号",
      value: (row) =>
        row.lot ? (
          <RelatedLink href={`/inventory/lots/${row.lot.id}`} allowed>
            {row.lot.number}
          </RelatedLink>
        ) : (
          "–"
        ),
    },
    { label: "倉庫", value: (row) => row.warehouse.name },
    {
      label: "数量",
      sortKey: "quantity",
      align: "right",
      value: (row) => <SignedQuantity value={row.quantity} unit={row.item.unit} />,
    },
    {
      label: "倉庫の残高",
      align: "right",
      value: (row) => <Quantity value={row.balanceAfter} unit={row.item.unit} />,
    },
    showCost && { label: "単価", align: "right", value: (row) => cost(row, formatDecimal(row.unitCost.toDecimalPlaces(2))) },
    showCost && {
      label: "金額",
      align: "right",
      value: (row) => cost(row, formatYen(row.amount.toDecimalPlaces(0))),
    },
    {
      label: "内容",
      className: "max-w-44 truncate",
      value: (row) => <MovementSource row={row} permissions={permissions} />,
    },
    { label: "登録者", value: (row) => row.createdBy?.name ?? "–" },
  ];
}
