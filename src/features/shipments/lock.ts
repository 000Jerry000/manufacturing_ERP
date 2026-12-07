import "server-only";
import { type ShipmentDetail, shipmentInclude } from "@/features/shipments/queries";
import type { Prisma } from "@/generated/prisma/client";
import { BusinessError } from "@/server/context";
import { lockRow } from "@/server/locks";

/** 受注 → 出荷の順にロックする。出荷の取消と、検収の登録・取消で使う */
export async function loadShipmentForUpdate(tx: Prisma.TransactionClient, target: { id: string; version: number }): Promise<ShipmentDetail> {
  const found = await tx.shipment.findUnique({ where: { id: target.id } });
  if (!found) throw new BusinessError("対象の出荷が見つかりません。");
  await lockRow(tx, "sales_orders", found.salesOrderId);
  await lockRow(tx, "shipments", target.id, target.version);
  return tx.shipment.findUniqueOrThrow({ where: { id: target.id }, include: shipmentInclude });
}
