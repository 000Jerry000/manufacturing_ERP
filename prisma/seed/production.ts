import { calendarDaySchema } from "@/features/calendar/schema";
import { saveCalendarDays } from "@/features/calendar/service";
import { createWarehouseSchema } from "@/features/inventory/schema";
import { createWarehouse } from "@/features/inventory/service";
import { createLocationSchema } from "@/features/locations/schema";
import { createLocation, setItemLocation } from "@/features/locations/service";
import { createProcessSchema } from "@/features/processes/schema";
import { createProcess } from "@/features/processes/service";
import { updateRouting } from "@/features/products/routing-service";
import { routingSchema } from "@/features/products/schema";
import { businessToday } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { postMovements } from "@/server/stock";
import { SEED_CONTEXT, forMissing, idsByCode, openingDate } from "./helpers";
import { HOLIDAYS, LOCATIONS, PROCESSES, PROCESS_INSTRUCTIONS, ROUTINGS, WAREHOUSES } from "./production-data";

async function seedCalendar() {
  if ((await db.calendarDay.count()) > 0) return;
  const thisYear = Number(businessToday().slice(0, 4));
  for (const year of [thisYear - 1, thisYear, thisYear + 1]) {
    for (const [from, to, name] of HOLIDAYS) {
      await saveCalendarDays(
        SEED_CONTEXT,
        calendarDaySchema.parse({ from: `${year}-${from}`, to: `${year}-${to}`, type: "HOLIDAY", name }),
      );
    }
  }
}

async function seedProcesses() {
  const supplierId = idsByCode(await db.supplier.findMany());
  await forMissing(PROCESSES, await db.process.findMany(), async ({ supplier, quoteRate = "", notes = "", ...values }) =>
    createProcess(
      SEED_CONTEXT,
      createProcessSchema.parse({
        ...values,
        quoteRate,
        type: supplier ? "OUTSOURCED" : "INTERNAL",
        supplierId: supplier ? supplierId(supplier) : "",
        // コードの番号が、標準的な順番を表す
        sortOrder: String(Number(values.code.slice(2))),
        notes,
      }),
    ),
  );
}

async function seedRoutings() {
  const processId = idsByCode(await db.process.findMany());
  for (const [code, steps] of Object.entries(ROUTINGS)) {
    const product = await db.product.findFirst({
      where: { item: { code }, routings: { none: {} } },
      include: { item: true },
    });
    if (!product) continue;
    await updateRouting(
      SEED_CONTEXT,
      product.itemId,
      product.item.version,
      routingSchema.parse({
        notes: "",
        steps: steps.map(([process, first, second]) => {
          const isOutsourced = typeof second === "number";
          return {
            processId: processId(process),
            setupMinutes: isOutsourced ? "0" : first,
            runMinutes: isOutsourced ? "0" : second,
            outsourceUnitPrice: isOutsourced ? first : "0",
            outsourceDays: isOutsourced ? String(second) : "0",
            notes: PROCESS_INSTRUCTIONS[process] ?? "",
          };
        }),
      }),
    );
  }
}

/** 運用開始時の在庫。安全在庫より少し多めに持っていたことにする */
async function seedOpeningStock() {
  if ((await db.stockMovement.count()) > 0) return;
  const movedOn = openingDate();
  const items = await db.item.findMany({
    where: { isActive: true, safetyStock: { gt: 0 } },
    include: { material: true },
    orderBy: { code: "asc" },
  });
  const warehouses = await db.warehouse.findMany();
  await db.$transaction(async (tx) => {
    await postMovements(
      tx,
      SEED_CONTEXT,
      items.map((item) => ({
        type: "OPENING",
        itemId: item.id,
        warehouseId: warehouses.find((row) => row.defaultItemType === item.type)!.id,
        movedOn,
        quantity: toDecimal(item.safetyStock).mul(item.type === "MATERIAL" ? "1.5" : "1.2").ceil(),
        unitCost: item.standardCost,
        reason: "運用開始時の在庫",
      })),
    );
  });
}

async function seedLocations() {
  if ((await db.storageLocation.count()) > 0) return;
  const warehouses = await db.warehouse.findMany();
  const items = await db.item.findMany();
  for (const { warehouse: warehouseCode, items: itemCodes, ...values } of LOCATIONS) {
    // 登録済みの環境に追加するときは、残っている倉庫と品目だけを対象にする
    const warehouse = warehouses.find((row) => row.code === warehouseCode && row.isActive);
    if (!warehouse) continue;
    await createLocation(SEED_CONTEXT, createLocationSchema.parse({ ...values, warehouseId: warehouse.id }));
    const location = await db.storageLocation.findFirstOrThrow({
      where: { warehouseId: warehouse.id, code: values.code },
    });
    for (const item of items.filter((row) => itemCodes.includes(row.code))) {
      await setItemLocation(SEED_CONTEXT, { itemId: item.id, warehouseId: warehouse.id, locationId: location.id });
    }
  }
}

export async function seedProduction() {
  await seedCalendar();
  await forMissing(WAREHOUSES, await db.warehouse.findMany(), (row) =>
    createWarehouse(SEED_CONTEXT, createWarehouseSchema.parse(row)),
  );
  await seedLocations();
  await seedProcesses();
  await seedRoutings();
  await seedOpeningStock();
}
