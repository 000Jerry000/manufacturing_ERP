import { calendarDaySchema } from "@/features/calendar/schema";
import { saveCalendarDays } from "@/features/calendar/service";
import { createWarehouseSchema } from "@/features/inventory/schema";
import { createWarehouse } from "@/features/inventory/service";
import { createProcessSchema } from "@/features/processes/schema";
import { createProcess } from "@/features/processes/service";
import { updateRouting } from "@/features/products/routing-service";
import { routingSchema } from "@/features/products/schema";
import { businessToday, startOfBusinessDay } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";
import { postMovements } from "@/server/stock";
import { forMissing, idsByCode } from "./helpers";
import { HOLIDAYS, PROCESSES, ROUTINGS, WAREHOUSES } from "./production-data";

/** 取引の履歴は、この日の在庫から始まる(6 か月前の月初) */
export function openingDate(today = businessToday()): string {
  const [year, month] = today.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 - 6, 1)).toISOString().slice(0, 10);
}

async function seedCalendar() {
  if ((await db.calendarDay.count()) > 0) return;
  const thisYear = Number(businessToday().slice(0, 4));
  for (const year of [thisYear - 1, thisYear, thisYear + 1]) {
    for (const [from, to, name] of HOLIDAYS) {
      await saveCalendarDays(
        SYSTEM_CONTEXT,
        calendarDaySchema.parse({ from: `${year}-${from}`, to: `${year}-${to}`, type: "HOLIDAY", name }),
      );
    }
  }
}

async function seedProcesses() {
  const supplierId = idsByCode(await db.supplier.findMany());
  let sortOrder = 0;
  await forMissing(PROCESSES, await db.process.findMany(), async ({ supplier, notes = "", ...values }) =>
    createProcess(
      SYSTEM_CONTEXT,
      createProcessSchema.parse({
        ...values,
        type: supplier ? "OUTSOURCED" : "INTERNAL",
        supplierId: supplier ? supplierId(supplier) : "",
        sortOrder: String((sortOrder += 10)),
        notes,
      }),
    ),
  );
}

async function seedRoutings() {
  const processId = idsByCode(await db.process.findMany());
  for (const [code, steps] of Object.entries(ROUTINGS)) {
    const product = await db.product.findFirst({
      where: { item: { code }, routingSteps: { none: {} } },
      include: { item: true },
    });
    if (!product) continue;
    await updateRouting(
      SYSTEM_CONTEXT,
      product.itemId,
      product.item.version,
      routingSchema.parse({
        steps: steps.map(([process, first, second]) => {
          const isOutsourced = typeof second === "number";
          return {
            processId: processId(process),
            setupMinutes: isOutsourced ? "0" : first,
            runMinutes: isOutsourced ? "0" : second,
            outsourceUnitPrice: isOutsourced ? first : "0",
            outsourceDays: isOutsourced ? String(second) : "0",
            notes: "",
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
    const context = { ...SYSTEM_CONTEXT, now: startOfBusinessDay(movedOn) };
    await postMovements(
      tx,
      context,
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

export async function seedProduction() {
  await seedCalendar();
  await forMissing(WAREHOUSES, await db.warehouse.findMany(), (row) =>
    createWarehouse(SYSTEM_CONTEXT, createWarehouseSchema.parse(row)),
  );
  await seedProcesses();
  await seedRoutings();
  await seedOpeningStock();
}
