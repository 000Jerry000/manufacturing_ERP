import { afterAll, describe, expect, it } from "vitest";
import { getStockOverview } from "@/features/inventory/overview";
import { adjustStock, transferStock } from "@/features/inventory/service";
import { listLotStock, listMaterialStock } from "@/features/inventory/stock-queries";
import { materialStockListSchema } from "@/features/inventory/schema";
import { createLocationSchema } from "@/features/locations/schema";
import { createLocation, locationLifecycle, setItemLocation } from "@/features/locations/service";
import { shipmentSchema } from "@/features/shipments/schema";
import { createShipment } from "@/features/shipments/service";
import { sum } from "@/lib/money";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import {
  confirmedOrder,
  management,
  materialWarehouse,
  positionOf,
  productWarehouse,
  secondWarehouse,
  today,
  warehouse,
} from "../support/flows";

afterAll(() => db.$disconnect());

const balancesOf = async (itemId: string) => {
  const rows = await db.lotBalance.findMany({
    where: { lot: { itemId }, quantity: { gt: 0 } },
    include: { lot: true, warehouse: true },
    orderBy: [{ lot: { producedOn: "asc" } }, { lot: { number: "asc" } }, { warehouse: { code: "asc" } }],
  });
  return rows.map((row) => [row.lot.number, row.warehouse.code, row.quantity.toString()]);
};

/** 在庫をすべて出してから、日付の違う 2 つのロットを用意する */
async function twoLots(code: string) {
  const item = await itemByCode(code);
  const adjust = (direction: "IN" | "OUT", quantity: string, movedOn = today, warehouseId = productWarehouse.id) =>
    adjustStock(warehouse, { itemId: item.id, warehouseId, direction, quantity, movedOn, reason: "ロットの試験" });
  for (const row of await db.stockBalance.findMany({ where: { itemId: item.id, quantity: { gt: 0 } } })) {
    await adjust("OUT", row.quantity.toString(), today, row.warehouseId);
  }
  const since = await db.lot.findMany({ where: { itemId: item.id }, select: { id: true } });
  await adjust("IN", "10", addCalendarDays(today, -3));
  await adjust("IN", "10", addCalendarDays(today, -1));
  const lots = await db.lot.findMany({
    where: { itemId: item.id, id: { notIn: since.map((row) => row.id) } },
    orderBy: { producedOn: "asc" },
  });
  return { item, lots: lots as [(typeof lots)[number], (typeof lots)[number]], adjust };
}

describe("製品のロット", () => {
  it("指定しなければ古いロットから使い、指定すればそのロットだけを使う", async () => {
    const { item, lots, adjust } = await twoLots("P00014");
    const [old, recent] = lots;
    await adjust("OUT", "12");
    expect(await balancesOf(item.id)).toEqual([[recent.number, "W02", "8"]]);
    // 2 つのロットにまたがる出庫は、ロットごとの行に分ける
    const issued = await db.stockMovement.findMany({
      where: { itemId: item.id, quantity: { lt: 0 } },
      orderBy: { id: "desc" },
      take: 2,
    });
    expect(issued.map((row) => [row.lotId, row.quantity.toString(), row.balanceAfter.toString()])).toEqual([
      [recent.id, "-2", "8"],
      [old.id, "-10", "10"],
    ]);
    await expect(
      adjustStock(warehouse, {
        itemId: item.id,
        warehouseId: productWarehouse.id,
        direction: "OUT",
        lotId: old.id,
        quantity: "1",
        movedOn: today,
        reason: "ロットの試験",
      }),
    ).rejects.toThrow(`ロット ${old.number} の在庫が不足しています`);
  });

  it("倉庫を移しても、同じロットのまま残る", async () => {
    const { item, lots } = await twoLots("P00015");
    const [old, recent] = lots;
    const before = await positionOf(item.id);
    await transferStock(warehouse, {
      itemId: item.id,
      fromWarehouseId: productWarehouse.id,
      toWarehouseId: secondWarehouse.id,
      quantity: "13",
      movedOn: today,
      reason: "置き場の都合",
    });
    expect(await balancesOf(item.id)).toEqual([
      [old.number, "W03", "10"],
      [recent.number, "W02", "7"],
      [recent.number, "W03", "3"],
    ]);
    const after = await positionOf(item.id);
    expect([after.onHand.toString(), after.unitCost.toString()]).toEqual([
      before.onHand.toString(),
      before.unitCost.toString(),
    ]);
  });

  it("出荷するロットを選べる", async () => {
    const { item, lots } = await twoLots("P00016");
    const [old, recent] = lots;
    const { orderId, lineId } = await confirmedOrder("P00016", "C0009", "6");
    const { id } = await createShipment(
      warehouse,
      shipmentSchema.parse({
        salesOrderId: orderId,
        warehouseId: productWarehouse.id,
        shippedOn: today,
        deliveryPlace: "",
        carrier: "",
        trackingNumber: "",
        notes: "",
        lines: [{ salesOrderLineId: lineId, lotId: recent.id, quantity: "6" }],
      }),
    );
    const movements = await db.stockMovement.findMany({ where: { shipmentLine: { shipmentId: id } } });
    expect(movements.map((row) => [row.lotId, row.quantity.toString()])).toEqual([[recent.id, "-6"]]);
    expect(await balancesOf(item.id)).toEqual([
      [old.number, "W02", "10"],
      [recent.number, "W02", "4"],
    ]);
  });

  it("同時に出庫しても、在庫より多くは出せない", async () => {
    const { item, adjust } = await twoLots("P00018");
    const results = await Promise.allSettled([adjust("OUT", "15"), adjust("OUT", "15")]);
    expect(results.map((row) => row.status).toSorted()).toEqual(["fulfilled", "rejected"]);
    expect((await positionOf(item.id)).onHand.toString()).toBe("5");
  });

  it("業務サービスを通さずに、ロットの在庫数を変えられない", async () => {
    const { item, lots } = await twoLots("P00013");
    const key = { lotId_warehouseId: { lotId: lots[0].id, warehouseId: productWarehouse.id } };
    await expect(db.lotBalance.update({ where: key, data: { quantity: { increment: 1 } } })).rejects.toThrow(
      "ロットの在庫数が入出庫の台帳と一致しません",
    );
    const row = await db.stockMovement.findFirstOrThrow({ where: { itemId: item.id, lotId: lots[0].id } });
    await expect(
      db.stockMovement.create({ data: { ...row, id: undefined, lotId: null, createdAt: undefined } }),
    ).rejects.toThrow("ロットが必要です");
  });
});

describe("棚番", () => {
  it("同じ倉庫の棚番だけを割り当てられ、使っている棚番は止められない", async () => {
    const item = await itemByCode("M00027");
    const code = "Z-99";
    await createLocation(warehouse, createLocationSchema.parse({ warehouseId: materialWarehouse.id, code: "z-99", name: "" }));
    await expect(
      createLocation(warehouse, createLocationSchema.parse({ warehouseId: materialWarehouse.id, code, name: "" })),
    ).rejects.toThrow();
    const location = await db.storageLocation.findFirstOrThrow({ where: { warehouseId: materialWarehouse.id, code } });
    const assign = (warehouseId: string, locationId: string | null) =>
      setItemLocation(warehouse, { itemId: item.id, warehouseId, locationId });
    await expect(assign(secondWarehouse.id, location.id)).rejects.toThrow("使用中の棚番");

    const original = await db.itemLocation.findFirstOrThrow({
      where: { itemId: item.id, warehouseId: materialWarehouse.id },
    });
    await assign(materialWarehouse.id, location.id);
    const listed = await listMaterialStock(materialStockListSchema.parse({ q: code }), management.actor.permissions);
    expect(listed.map((row) => row.position.code)).toEqual([item.code]);
    await expect(locationLifecycle.setActive(warehouse, location.id, false)).rejects.toThrow("割り当てている棚番");
    await assign(materialWarehouse.id, original.locationId);
    await locationLifecycle.setActive(warehouse, location.id, false);
    await expect(assign(materialWarehouse.id, location.id)).rejects.toThrow("使用中の棚番");
    await locationLifecycle.remove(warehouse, location.id);
  });
});

describe("在庫の概況", () => {
  it("区分ごと、倉庫ごと、ロットごとの金額は、どれも在庫金額と一致する", async () => {
    const { permissions } = management.actor;
    const { values, short } = await getStockOverview(permissions);
    const total = values!.material.add(values!.product).toString();
    expect(sum(values!.categories.map((row) => row.value)).toString()).toBe(total);
    expect(sum(values!.warehouses.map((row) => row.value)).toString()).toBe(total);
    const lots = await listLotStock(db, permissions);
    expect(sum(lots.map((row) => row.value!)).toString()).toBe(values!.product.toString());
    expect(short.rows.every((row) => row.shortage.gt(0))).toBe(true);
  });

  it("単価を見られない人には、金額を返さない", async () => {
    expect((await getStockOverview(new Set(["inventory.view"]))).values).toBeNull();
  });
});
