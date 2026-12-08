import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { BusinessError } from "@/server/context";

/** version 列を持つテーブル */
export type LockableTable =
  | "roles"
  | "customers"
  | "suppliers"
  | "employees"
  | "items"
  | "product_categories"
  | "material_categories"
  | "quotations"
  | "sales_orders"
  | "processes"
  | "production_orders"
  | "purchase_orders"
  | "purchase_requests"
  | "goods_receipts"
  | "purchase_returns"
  | "work_logs"
  | "inspections"
  | "inspection_standards"
  | "defect_categories"
  | "defect_reports"
  | "shipments"
  | "prior_sales"
  | "invoices"
  | "payments"
  | "stocktakes"
  | "attendance_months"
  | "attendance_corrections"
  | "leave_requests"
  | "work_patterns"
  | "warehouses"
  | "storage_locations";

/**
 * 更新対象の行をロックする。
 * version を渡すと、編集を始めたあとに別の利用者が更新していないかも確認する。
 */
export async function lockRow(
  tx: Prisma.TransactionClient,
  table: LockableTable,
  id: string,
  version?: number,
) {
  const rows = await tx.$queryRaw<{ version: number }[]>`
    SELECT version FROM ${Prisma.raw(`"${table}"`)} WHERE id = ${id}::uuid FOR UPDATE`;
  const row = rows[0];
  if (!row) {
    throw new BusinessError("対象のデータが見つかりません。削除された可能性があります。");
  }
  if (version !== undefined && row.version !== version) {
    throw new BusinessError(
      "ほかの利用者がこのデータを更新しました。画面を再読み込みして内容を確認してください。",
    );
  }
}

/**
 * 品目ごとの手配(購買依頼と発注)を直列化する。同じ不足を、2 人が同時に手配しないようにする。
 * 入出庫の記録は待たせない。デッドロックを避けるため、必ず ID の順にロックする。
 */
export async function lockItemsForReorder(tx: Prisma.TransactionClient, itemIds: readonly string[]) {
  await tx.$queryRaw`
    SELECT id FROM items WHERE id = ANY(${[...itemIds]}::uuid[]) ORDER BY id FOR NO KEY UPDATE`;
}
