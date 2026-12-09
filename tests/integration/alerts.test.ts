import { afterAll, describe, expect, it, vi } from "vitest";

// 期限の警告の URL は、合言葉が設定されているときだけ使える。環境変数は読み込むときに確かめるため、先に設定する
const CRON_SECRET = vi.hoisted(() => {
  const secret = "test-cron-secret-0123456789";
  process.env.CRON_SECRET = secret;
  return secret;
});

import { GET as cronAlerts } from "@/app/api/cron/alerts/route";
import { adjustStockSchema } from "@/features/inventory/schema";
import { adjustStock } from "@/features/inventory/service";
import { createMaterialSchema } from "@/features/materials/schema";
import { createMaterial } from "@/features/materials/service";
import { sendDueAlerts } from "@/features/notifications/alerts";
import { addCalendarDays, addMonths, monthRange, timeOn } from "@/lib/work-calendar";
import { latestClosingDate } from "@/lib/payment-terms";
import { toIsoDate } from "@/lib/format";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";
import {
  accounting,
  approve,
  bill,
  buyer,
  confirmSalesOrder,
  materialWarehouse,
  newCustomer,
  orderMaterial,
  planner,
  productWarehouse,
  releasedPlan,
  ship,
  today,
  warehouse,
} from "../support/flows";
import { newProduct, newWorkshop } from "../support/workshop";

afterAll(() => db.$disconnect());

const alertsOf = (userId: string, dedupeKey: string) =>
  db.notification.findMany({ where: { userId, dedupeKey }, orderBy: { createdAt: "asc" } });

const adjust = (itemId: string, warehouseId: string, direction: "IN" | "OUT", quantity: string) =>
  adjustStock(
    warehouse,
    adjustStockSchema.parse({ itemId, warehouseId, direction, quantity, movedOn: today, reason: "警告の確認" }),
  );

describe("在庫の警告", () => {
  it("入出庫で、在庫が発注点(安全在庫)を下回ったときだけ、補充を手配する人に 1 日 1 回知らせる", async () => {
    const steel = await db.materialCategory.findFirstOrThrow({ where: { isActive: true } });
    const { id } = await createMaterial(
      SYSTEM_CONTEXT,
      createMaterialSchema.parse({
        code: "",
        name: "警告用の角材",
        categoryId: steel.id,
        grade: "",
        dimensions: "",
        unit: "本",
        standardCost: "300",
        orderLot: "10",
        safetyStock: "10",
        reorderPoint: "20",
        leadTimeDays: "3",
        defaultSupplierId: "",
        notes: "",
      }),
    );
    const key = `low-stock:${id}:${today}`;

    await adjust(id, materialWarehouse.id, "IN", "30");
    await adjust(id, materialWarehouse.id, "OUT", "5");
    expect(await alertsOf(buyer.actor!.id, key), "発注点より上なら知らせない").toHaveLength(0);

    await adjust(id, materialWarehouse.id, "OUT", "10");
    const [alert, ...others] = await alertsOf(buyer.actor!.id, key);
    expect(others).toHaveLength(0);
    expect(alert).toMatchObject({ category: "ALERT", href: `/inventory/${id}`, readAt: null });
    expect(alert!.title).toBe("警告用の角材 の在庫が発注点を下回りました");
    expect(alert!.body).toContain("在庫 15本(発注点 20本)");
    expect(await alertsOf(planner.actor!.id, key), "材料は、製造の担当には知らせない").toHaveLength(0);

    // 下回ったままの出庫や、いったん戻してまた下回ったときは、同じ日には重ねて知らせない
    await adjust(id, materialWarehouse.id, "OUT", "10");
    await adjust(id, materialWarehouse.id, "IN", "20");
    await adjust(id, materialWarehouse.id, "OUT", "20");
    expect(await alertsOf(buyer.actor!.id, key)).toHaveLength(1);
  });

  it("製品は、安全在庫を下回ったときに、製造の担当に知らせる。下限のない品目は知らせない", async () => {
    const product = await newProduct("警告用の部品");
    await db.item.update({ where: { id: product }, data: { safetyStock: "5" } });
    const silent = await newProduct("下限のない部品");
    const key = (itemId: string) => `low-stock:${itemId}:${today}`;

    for (const itemId of [product, silent]) {
      await adjust(itemId, productWarehouse.id, "IN", "8");
      await adjust(itemId, productWarehouse.id, "OUT", "4");
    }
    const [alert] = await alertsOf(planner.actor!.id, key(product));
    expect(alert!.title).toBe("警告用の部品 の在庫が安全在庫を下回りました");
    expect(alert!.body).toContain("在庫 4個(安全在庫 5個)");
    expect(await alertsOf(buyer.actor!.id, key(product))).toHaveLength(0);
    expect(await db.notification.count({ where: { dedupeKey: key(silent) } })).toBe(0);
  });
});

describe("期限の警告", async () => {
  const customer = await newCustomer();
  const lastMonth = monthRange(addMonths(today.slice(0, 7), -1));
  const order = await confirmSalesOrder(customer.id, [{ product: "P00001", quantity: "2", unitPrice: "5000" }], lastMonth.from);
  await ship(order, ["2"], lastMonth.to);
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: await bill(customer.id, latestClosingDate(today, 31)) },
  });
  const shop = await newWorkshop();
  const production = await db.productionOrder.findUniqueOrThrow({ where: { id: await releasedPlan(shop.shaft, "5") } });
  const purchase = await orderMaterial(shop.bar, "10");
  await approve(purchase.id);
  const purchaseLine = await db.purchaseOrderLine.findFirstOrThrow({ where: { purchaseOrderId: purchase.id } });

  const keys = {
    invoice: `invoice-overdue:${invoice.id}:${toIsoDate(invoice.dueDate)}`,
    production: `production-late:${production.id}:${toIsoDate(production.dueDate)}`,
    purchase: `purchase-late:${purchase.id}:${toIsoDate(purchaseLine.dueDate)}`,
  };
  // すべての期限を過ぎた日の朝
  const later = [invoice.dueDate, production.dueDate, purchaseLine.dueDate].map(toIsoDate).sort().at(-1)!;
  const morning = { ...SYSTEM_CONTEXT, now: timeOn(addCalendarDays(later, 1), "08:30") };

  it("期限の前は知らせない", async () => {
    await sendDueAlerts({ ...SYSTEM_CONTEXT, now: timeOn(today, "08:30") });
    expect(await db.notification.count({ where: { dedupeKey: { in: Object.values(keys) } } })).toBe(0);
  });

  it("支払期限・必要日・納期を過ぎたものを、それぞれの担当に 1 回だけ知らせる", async () => {
    const first = await sendDueAlerts(morning);
    expect(first.sent).toBeGreaterThan(0);

    const [billed] = await alertsOf(accounting.actor!.id, keys.invoice);
    expect(billed).toMatchObject({ category: "ALERT", href: `/invoices/${invoice.id}` });
    expect(billed!.body).toContain("入金の残り 11,000円");
    const [late] = await alertsOf(planner.actor!.id, keys.production);
    expect(late).toMatchObject({ href: `/production-orders/${production.id}` });
    expect(late!.title).toContain("必要日を過ぎました");
    const [delayed] = await alertsOf(buyer.actor!.id, keys.purchase);
    expect(delayed).toMatchObject({ href: `/purchase-orders/${purchase.id}` });
    expect(delayed!.title).toContain("納期を過ぎました");
    expect(await alertsOf(buyer.actor!.id, keys.invoice), "請求は、購買の担当には知らせない").toHaveLength(0);

    // 同じ日に呼び直しても、次の日に呼んでも、同じ書類と期限は重ねて知らせない
    expect((await sendDueAlerts(morning)).sent).toBe(0);
    await sendDueAlerts({ ...SYSTEM_CONTEXT, now: timeOn(addCalendarDays(later, 2), "08:30") });
    expect(await alertsOf(accounting.actor!.id, keys.invoice)).toHaveLength(1);
  });

  it("通知を止めた人には送らない", async () => {
    await db.notificationPreference.create({
      data: { userId: accounting.actor!.id, category: "ALERT", isEnabled: false },
    });
    const customer2 = await newCustomer();
    const order2 = await confirmSalesOrder(customer2.id, [{ product: "P00001", quantity: "1" }], lastMonth.from);
    await ship(order2, ["1"], lastMonth.to);
    const invoice2 = await db.invoice.findUniqueOrThrow({
      where: { id: await bill(customer2.id, latestClosingDate(today, 31)) },
    });
    await sendDueAlerts({ ...SYSTEM_CONTEXT, now: timeOn(addCalendarDays(toIsoDate(invoice2.dueDate), 1), "08:30") });
    const key = `invoice-overdue:${invoice2.id}:${toIsoDate(invoice2.dueDate)}`;
    expect(await alertsOf(accounting.actor!.id, key)).toHaveLength(0);
    await db.notificationPreference.delete({
      where: { userId_category: { userId: accounting.actor!.id, category: "ALERT" } },
    });
  });
});

describe("期限の警告の URL(Vercel Cron)", () => {
  const call = (authorization?: string) =>
    cronAlerts(
      new Request("http://localhost/api/cron/alerts", {
        headers: authorization ? { authorization } : {},
      }),
    );

  it("合言葉のない呼び出しは断る", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong-secret-0123456789")).status).toBe(401);
    expect((await call(CRON_SECRET)).status, "Bearer を付けない").toBe(401);
  });

  it("合言葉があれば、期限の警告を送り、件数だけを返す", async () => {
    const response = await call(`Bearer ${CRON_SECRET}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ status: "ok" });
    expect(Object.keys(body).sort()).toEqual(["invoices", "productionOrders", "purchaseOrders", "sent", "status"]);
  });
});
