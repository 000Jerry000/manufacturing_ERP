import { goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { createGoodsReceipt } from "@/features/goods-receipts/service";
import { getPositions, roundUpToLot } from "@/features/inventory/positions";
import { adjustStock } from "@/features/inventory/service";
import * as purchasing from "@/features/purchase-orders/service";
import { toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { weekdayOf } from "@/lib/work-calendar";
import { db } from "@/server/db";
import type { Day } from "./world";

/** 発注した明細ごとの、届く日と届き方 */
type Delivery = { on: string; isSplit: boolean; hasReject: boolean };

/** 仕入れた消耗品を、決まった間隔で使う [材料, 数量] */
const CONSUMPTION: [code: string, quantity: string][] = [["M00038", "18"], ["M00039", "4"], ["M00040", "60"]];

/** 購買と、倉庫の入荷の 1 日 */
export class Purchasing {
  private readonly deliveries = new Map<string, Delivery>();
  private hasLateDelivery = false;

  async run(day: Day) {
    await this.approveWaiting(day);
    await this.receive(day);
    await this.orderSubcontracts(day);
    await this.orderMaterials(day);
    await this.consume(day);
  }

  private async approveWaiting(day: Day) {
    const rows = await db.purchaseOrder.findMany({ where: { status: "PENDING" }, orderBy: { number: "asc" } });
    for (const row of rows) await purchasing.approvePurchaseOrder(day.as("management"), row);
  }

  private async request(day: Day, id: string) {
    await purchasing.requestPurchaseOrderApproval(day.as("purchasing"), { id, version: 1 });
  }

  /** 月・水・金に、不足している材料をまとめて発注する */
  private async orderMaterials(day: Day) {
    if (weekdayOf(day.date) % 2 === 0) return;
    const shortages = (await getPositions(db, { type: "MATERIAL" })).filter((row) => row.shortage.gt(0));
    if (shortages.length === 0) return;
    const materials = await db.material.findMany({ where: { itemId: { in: shortages.map((row) => row.itemId) } } });
    const created = await purchasing.orderShortages(
      day.as("purchasing"),
      shortages.map((row) => {
        const { orderLot } = materials.find((material) => material.itemId === row.itemId)!;
        // すぐに次の不足が出ないよう、安全在庫の半分を上乗せする
        return { itemId: row.itemId, quantity: roundUpToLot(row.shortage.add(row.safetyStock.div(2)), orderLot).toString() };
      }),
    );
    for (const { id } of created) await this.request(day, id);
  }

  /** 前の工程が終わった外注工程を発注する */
  private async orderSubcontracts(day: Day) {
    const orders = await db.productionOrder.findMany({
      where: { status: "IN_PROGRESS", operations: { some: { isOutsourced: true, status: "PENDING" } } },
      include: {
        operations: {
          orderBy: { sequence: "asc" },
          include: { purchaseOrderLines: { where: { purchaseOrder: { status: { not: "CANCELLED" } } } } },
        },
      },
      orderBy: { number: "asc" },
    });
    for (const order of orders) {
      const next = order.operations.find((row) => row.status !== "COMPLETED");
      if (!next?.isOutsourced || next.purchaseOrderLines.length > 0) continue;
      const { id } = await purchasing.orderOperation(day.as("purchasing"), next.id);
      await this.request(day, id);
    }
  }

  private deliveryOf(day: Day, line: { id: string; dueDate: Date; item: object | null }) {
    const known = this.deliveries.get(line.id);
    if (known) return known;
    const { random, calendar, today } = day.world;
    const promised = toIsoDate(line.dueDate);
    const isMaterial = line.item !== null;
    const isSplit = isMaterial && random.chance(0.08);
    const isLate = !isSplit && random.chance(0.07);
    const delivery: Delivery = {
      // 分納では、納期より前に一部が届く
      on: calendar.shift(promised, isSplit ? -2 : isLate ? random.int(1, 3) : 0),
      isSplit,
      hasReject: isMaterial && random.chance(0.03),
    };
    // 直近の 1 件だけは、納期を過ぎても届いていないことにする
    if (isMaterial && !this.hasLateDelivery && promised >= calendar.shift(today, -4) && promised < today) {
      this.hasLateDelivery = true;
      delivery.on = calendar.shift(today, 2);
    }
    this.deliveries.set(line.id, delivery);
    return delivery;
  }

  private async receive(day: Day) {
    const { calendar, random } = day.world;
    const orders = await db.purchaseOrder.findMany({
      where: { status: "ORDERED" },
      include: { lines: { orderBy: { lineNumber: "asc" }, include: { item: { include: { material: true } } } } },
      orderBy: { number: "asc" },
    });
    for (const order of orders) {
      const arrived = order.lines.filter(
        (line) => line.receivedQuantity.lt(line.quantity) && this.deliveryOf(day, line).on <= day.date,
      );
      if (arrived.length === 0) continue;
      const lines = arrived.map((line) => {
        const { isSplit, hasReject } = this.deliveryOf(day, line);
        const remaining = toDecimal(line.quantity).sub(toDecimal(line.receivedQuantity));
        const lot = toDecimal(line.item?.material?.orderLot ?? 1);
        const first = remaining.mul("0.6").div(lot).floor().mul(lot);
        const delivered = isSplit && first.gt(0) ? first : remaining;
        const isRejected = hasReject && delivered.gt(lot);
        // 分納や返品の残りは、数日後に届く
        this.deliveries.set(line.id, { on: calendar.shift(day.date, isRejected ? 3 : 2), isSplit: false, hasReject: false });
        return {
          purchaseOrderLineId: line.id,
          deliveredQuantity: delivered.toString(),
          rejectedQuantity: isRejected ? lot.toString() : "0",
          rejectReason: isRejected ? random.pick(["表面にきずがある", "寸法が注文と違う", "さびが出ている"]) : "",
        };
      });
      await createGoodsReceipt(
        day.as("warehouse"),
        goodsReceiptSchema.parse({
          purchaseOrderId: order.id,
          warehouseId: day.world.warehouseId("MATERIAL"),
          receiptDate: day.date,
          deliveryNoteNumber: `D${random.int(10_000, 99_999)}`,
          notes: "",
          lines,
        }),
      );
    }
  }

  private async consume(day: Day) {
    if (day.daysAgo % 12 !== 0) return;
    for (const [code, quantity] of CONSUMPTION) {
      const item = await db.item.findUniqueOrThrow({ where: { code }, include: { stock: true } });
      if (!item.stock?.quantity.gte(quantity)) continue;
      await adjustStock(day.as("warehouse"), {
        itemId: item.id,
        warehouseId: day.world.warehouseId("MATERIAL"),
        direction: "OUT",
        quantity,
        movedOn: day.date,
        reason: "現場での使用",
      });
    }
  }
}
