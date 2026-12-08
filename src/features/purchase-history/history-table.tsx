import type { TableColumns } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { canViewMaterialCost } from "@/features/items/access";
import type { PurchaseEntry } from "@/features/purchase-history/queries";
import { formatDate, formatDecimal, formatYen } from "@/lib/format";
import type { Permission } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** 前回の単価との差を、単価の下に添える */
function UnitPriceChange({ entry }: { entry: PurchaseEntry }) {
  const change = entry.previousPrice && entry.unitPrice.sub(entry.previousPrice);
  return (
    <>
      {formatDecimal(entry.unitPrice)}
      {change && !change.isZero() && (
        <p className={cn("text-xs", change.isPositive() ? "text-destructive" : "text-muted-foreground")}>
          前回より{change.isPositive() ? "+" : ""}
          {formatDecimal(change)}
        </p>
      )}
    </>
  );
}

/** 購買履歴の一覧で共通の列。材料の画面では、材料の列を省く */
export function purchaseHistoryTableColumns(
  permissions: ReadonlySet<Permission>,
  options: { showItem: boolean },
): TableColumns<PurchaseEntry> {
  const showPrice = canViewMaterialCost(permissions);
  return [
    { label: "日付", sortKey: "date", value: (row) => formatDate(row.date) },
    {
      label: "伝票番号",
      value: (row) => (
        <span className="inline-flex items-center gap-2">
          <RelatedLink href={row.document.href} allowed={permissions.has("goodsReceipts.view")}>
            {row.document.number}
          </RelatedLink>
          {row.kind === "RETURN" && <StatusBadge tone="warning">返品</StatusBadge>}
        </span>
      ),
    },
    {
      label: "発注番号",
      value: (row) => (
        <RelatedLink href={`/purchase-orders/${row.order.id}`} allowed={permissions.has("purchaseOrders.view")}>
          {row.order.number}
        </RelatedLink>
      ),
    },
    {
      label: "仕入先",
      sortKey: "supplier",
      value: (row) => (
        <RelatedLink href={`/suppliers/${row.supplier.id}`} allowed={permissions.has("suppliers.view")}>
          {row.supplier.name}
        </RelatedLink>
      ),
    },
    options.showItem && {
      label: "材料・品名",
      sortKey: "item",
      value: (row) => (
        <>
          {row.item ? (
            <RelatedLink href={`/materials/${row.item.id}`} allowed={permissions.has("materials.view")}>
              <span className="mr-2 tabular-nums">{row.item.code}</span>
              {row.name}
            </RelatedLink>
          ) : (
            row.name
          )}
          {row.specification && <p className="text-xs text-muted-foreground">{row.specification}</p>}
        </>
      ),
    },
    { label: "数量", align: "right", value: (row) => <Quantity value={row.quantity} unit={row.unit} /> },
    showPrice && {
      label: "単価",
      sortKey: "unitPrice",
      align: "right",
      value: (row) => <UnitPriceChange entry={row} />,
    },
    showPrice && { label: "金額(税抜)", sortKey: "amount", align: "right", value: (row) => formatYen(row.amount) },
    {
      label: "納期",
      value: (row) =>
        row.daysLate === null ? (
          "–"
        ) : (
          <>
            {formatDate(row.dueDate)}
            {row.daysLate > 0 && <p className="text-xs text-destructive">{row.daysLate}日遅れ</p>}
          </>
        ),
    },
  ];
}
