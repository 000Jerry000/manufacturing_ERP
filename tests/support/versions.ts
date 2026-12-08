import { db } from "@/server/db";

type Versioned =
  | "quotation"
  | "salesOrder"
  | "productionOrder"
  | "purchaseRequest"
  | "purchaseOrder"
  | "goodsReceipt"
  | "inspection"
  | "workLog"
  | "shipment"
  | "invoice"
  | "payment";

/** 画面を開いたときと同じ、伝票の ID と版 */
export async function targetOf(table: Versioned, id: string): Promise<{ id: string; version: number }> {
  const { version } = await (db[table] as typeof db.quotation).findUniqueOrThrow({ where: { id } });
  return { id, version };
}

/** 伝票に残っている監査ログの要約を、古い順に返す */
export const auditOf = async (entityId: string) =>
  (await db.auditLog.findMany({ where: { entityId }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] })).map((row) => row.summary);
