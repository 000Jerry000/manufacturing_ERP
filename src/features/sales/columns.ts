import { type SaleLineRow, saleStatusOf } from "@/features/sales/queries";
import { SALE_STATUS, SALE_TYPE_LABELS } from "@/features/sales/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

const COST_COLUMNS: readonly Column<SaleLineRow>[] = [
  ["売上原価", ({ line }) => line.cost.toString(), "number"],
  ["粗利", ({ line }) => line.amount.sub(line.cost).toString(), "number"],
];

export const saleTypeLabel = (row: { type: keyof typeof SALE_TYPE_LABELS; reversesId: string | null }) =>
  SALE_TYPE_LABELS[row.type] + (row.reversesId ? "の取消" : "");

export const saleColumns = (showCost: boolean): readonly Column<SaleLineRow>[] => [
  ["売上番号", ({ sale }) => sale.number],
  ["計上日", ({ sale }) => formatDate(sale.salesDate)],
  ["種類", ({ sale }) => saleTypeLabel(sale)],
  ["得意先コード", ({ sale }) => sale.customer.code],
  ["得意先名", ({ sale }) => sale.customer.name],
  ["受注番号", ({ sale }) => sale.salesOrder.number],
  ["出荷番号", ({ sale }) => sale.shipment.number],
  ["営業担当", ({ sale }) => sale.salesOrder.salesRep?.name ?? ""],
  ["製品コード", ({ line }) => line.item?.code ?? ""],
  ["品名", ({ line }) => line.name],
  ["数量", ({ line }) => line.quantity.toString(), "number"],
  ["単位", ({ line }) => line.unit],
  ["単価", ({ line }) => line.unitPrice.toString(), "number"],
  ["値引率(%)", ({ line }) => line.discountRate.toString(), "number"],
  ["金額(税抜)", ({ line }) => line.amount.toString(), "number"],
  ["税率(%)", ({ line }) => String(line.taxRate), "number"],
  ...(showCost ? COST_COLUMNS : []),
  ["請求番号", ({ sale }) => sale.invoices[0]?.invoice.number ?? ""],
  ["状態", ({ sale }) => SALE_STATUS[saleStatusOf(sale)].label],
  ["理由", ({ sale }) => sale.reason],
];
