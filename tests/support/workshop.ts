import { randomUUID } from "node:crypto";
import { loadCalendar } from "@/features/calendar/service";
import { createEmployeeSchema } from "@/features/employees/schema";
import { createEmployee } from "@/features/employees/service";
import { adjustStock } from "@/features/inventory/service";
import { createMaterialSchema } from "@/features/materials/schema";
import { createMaterial } from "@/features/materials/service";
import { createProcessSchema } from "@/features/processes/schema";
import { createProcess } from "@/features/processes/service";
import { updateBom } from "@/features/products/bom-service";
import { updateRouting } from "@/features/products/routing-service";
import { bomSchema, createProductSchema, routingSchema } from "@/features/products/schema";
import { createProduct } from "@/features/products/service";
import { createUser } from "@/features/users/service";
import { businessToday } from "@/lib/format";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";
import { contextFor } from "./actors";
import { confirmSalesOrder, materialWarehouse, productWarehouse, today, warehouse } from "./flows";

/**
 * 通しの業務のテストで使う、専用の製品、材料、工程、作業者。
 * ほかのテストの在庫や引き当てが混ざらないため、数量と金額を、手で計算した値と比べられる。
 */

export const calendar = await loadCalendar(db);
/** 今日か、休日なら直前の稼働日。作業と打刻は、この日に行ったことにする */
export const workday = calendar.isWorking(today) ? today : calendar.shift(today, -1);

const masterData = async () => ({
  parts: await db.productCategory.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
  steel: await db.materialCategory.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
  suppliers: await db.supplier.findMany({ where: { isActive: true, category: "MATERIAL" }, orderBy: { code: "asc" }, take: 2 }),
});

/** 材料。標準仕入先は、材料ごとに変えられる */
async function newMaterial(name: string, unit: "本" | "個", standardCost: string, orderLot: string, supplierId: string) {
  const { steel } = await masterData();
  const { id } = await createMaterial(
    SYSTEM_CONTEXT,
    createMaterialSchema.parse({
      code: "",
      name,
      categoryId: steel.id,
      grade: "",
      dimensions: "",
      unit,
      standardCost,
      orderLot,
      safetyStock: "0",
      reorderPoint: "0",
      leadTimeDays: "3",
      defaultSupplierId: supplierId,
      notes: "",
    }),
  );
  return id;
}

async function newProcess(name: string, laborRate: string, overheadRate: string) {
  const { id } = await createProcess(
    SYSTEM_CONTEXT,
    createProcessSchema.parse({
      code: "",
      name: `${name}${randomUUID().slice(0, 6)}`,
      type: "INTERNAL",
      supplierId: "",
      dailyCapacityMinutes: "480",
      sortOrder: "900",
      notes: "",
      laborRate,
      overheadRate,
    }),
  );
  return id;
}

/** 部品構成も工程も持たない製品。在庫から出荷する */
export async function newProduct(name: string, standardPrice = "1000") {
  const { parts } = await masterData();
  const { id } = await createProduct(
    SYSTEM_CONTEXT,
    createProductSchema.parse({
      code: "",
      name,
      categoryId: parts.id,
      drawingNumber: "",
      revision: "",
      customerId: "",
      unit: "個",
      standardPrice,
      standardCost: "600",
      safetyStock: "0",
      leadTimeDays: "5",
      notes: "",
    }),
  );
  return id;
}

/**
 * 駆動軸 1 個は、丸棒 0.5 本(ロス 5%)とボルト 4 個から、旋盤(段取り 30 分、1 個 2 分)と仕上げ(1 個 1 分)で作る。
 * 丸棒は 500 円、ボルトは 20 円。時間単価は、旋盤が労務費 3,000 円と経費 1,200 円、仕上げが 2,400 円と 600 円。
 */
export async function newWorkshop() {
  const { suppliers } = await masterData();
  const [barSupplier, boltSupplier] = [suppliers[0]!, suppliers[1]!];
  const bar = await newMaterial("丸棒 S45C φ20", "本", "500", "10", barSupplier.id);
  const bolt = await newMaterial("六角穴付ボルト M4", "個", "20", "100", boltSupplier.id);
  const lathe = await newProcess("旋盤", "3000", "1200");
  const finish = await newProcess("仕上げ", "2400", "600");
  const shaft = await newProduct("駆動軸", "2500");
  await updateBom(
    SYSTEM_CONTEXT,
    shaft,
    1,
    bomSchema.parse({
      effectiveFrom: "2020-04-01",
      notes: "",
      lines: [
        { componentItemId: bar, quantity: "0.5", lossRate: "5", notes: "" },
        { componentItemId: bolt, quantity: "4", lossRate: "0", notes: "" },
      ],
    }),
  );
  const step = { outsourceUnitPrice: "0", outsourceDays: "0", notes: "" };
  await updateRouting(
    SYSTEM_CONTEXT,
    shaft,
    (await db.item.findUniqueOrThrow({ where: { id: shaft } })).version,
    routingSchema.parse({
      notes: "",
      steps: [
        { processId: lathe, setupMinutes: "30", runMinutes: "2", ...step },
        { processId: finish, setupMinutes: "0", runMinutes: "1", ...step },
      ],
    }),
  );
  return { shaft, bar, bolt, lathe, finish, barSupplier, boltSupplier };
}

export type Workshop = Awaited<ReturnType<typeof newWorkshop>>;

/** 準備として、材料か製品の在庫を増やす */
export async function stock(itemId: string, quantity: string) {
  const item = await db.item.findUniqueOrThrow({ where: { id: itemId } });
  await adjustStock(warehouse, {
    itemId,
    warehouseId: item.type === "MATERIAL" ? materialWarehouse.id : productWarehouse.id,
    direction: "IN",
    quantity,
    movedOn: businessToday(),
    reason: "通しのテストの準備",
  });
}

/** 準備として、確定した受注を作る。受注そのものは、シナリオ 1 で確かめている */
export async function orderFor(customerId: string, lines: [itemId: string, quantity: string, unitPrice: string][]) {
  const items = await db.item.findMany({ where: { id: { in: lines.map(([itemId]) => itemId) } } });
  return confirmSalesOrder(
    customerId,
    lines.map(([itemId, quantity, unitPrice]) => ({
      product: items.find((row) => row.id === itemId)!.code,
      quantity,
      unitPrice,
    })),
  );
}

/** 打刻と作業が、ほかのテストの記録と重ならないように、新しい社員と利用者を作る */
export async function newWorker(name: string, roleCode = "PRODUCTION_WORKER") {
  const account = `flow-${randomUUID().slice(0, 8)}`;
  const colleague = await db.employee.findFirstOrThrow({ where: { user: { email: "worker@arctech.example" } } });
  const employee = await createEmployee(
    SYSTEM_CONTEXT,
    createEmployeeSchema.parse({
      code: "",
      name,
      nameKana: "シケン サギョウシャ",
      departmentId: colleague.departmentId,
      position: "",
      employmentType: "REGULAR",
      workPatternId: "NONE",
      hireDate: "2020-04-01",
      email: "",
      phone: "",
      notes: "",
    }),
  );
  await createUser(
    SYSTEM_CONTEXT,
    { name, nameKana: "シケン サギョウシャ", email: `${account}@arctech.example`, employeeId: employee.id, roleCodes: [roleCode] },
    { password: randomUUID() },
  );
  return { ...(await contextFor(account)), employeeId: employee.id };
}
