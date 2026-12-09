import { afterAll, describe, expect, it } from "vitest";
import { nextClosingMonth, summarizeMonth } from "@/features/closing/queries";
import { closeMonth, reopenMonth } from "@/features/closing/service";
import { adjustStock } from "@/features/inventory/service";
import { paymentSchema } from "@/features/payments/schema";
import { createPayment } from "@/features/payments/service";
import { addMonths } from "@/lib/work-calendar";
import { closedThrough } from "@/server/closing";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import { accounting, newCustomer, productWarehouse, today, warehouse } from "../support/flows";

afterAll(async () => {
  // ほかのテストに影響しないよう、残した締めを消す
  await db.monthlyClosing.deleteMany({ where: { month: { lt: new Date("2021-01-01T00:00:00Z") } } });
  await db.$disconnect();
});

const customer = await newCustomer();
const product = await itemByCode("P00001");

const payment = (receivedOn: string) =>
  createPayment(
    accounting,
    paymentSchema.parse({
      customerId: customer.id,
      receivedOn,
      method: "TRANSFER",
      amount: "1000",
      feeAmount: "",
      payerName: "",
      notes: "",
      allocations: [],
    }),
  );

const adjust = (movedOn: string) =>
  adjustStock(warehouse, {
    itemId: product.id,
    warehouseId: productWarehouse.id,
    direction: "IN",
    quantity: "1",
    movedOn,
    reason: "月次締めの試験",
  });

describe("月次締め", () => {
  it("終わった月を古い順に締め、締めた月の日付の取引を断り、最後の月から解除できる", async () => {
    // テストのデータに影響しないよう、ずっと前の月を使う
    expect(await closedThrough(db)).toBeNull();
    expect(await nextClosingMonth(today)).toBe(addMonths(today.slice(0, 7), -1));
    await expect(closeMonth(accounting, { month: today.slice(0, 7), notes: "" })).rejects.toThrow("まだ終わっていない");

    await closeMonth(accounting, { month: "2020-01", notes: "試験" });
    expect(await closedThrough(db)).toBe("2020-01-31");
    expect(await nextClosingMonth(today)).toBe("2020-02");
    await expect(closeMonth(accounting, { month: "2020-03", notes: "" })).rejects.toThrow("次に締める月は2020年2月");
    await closeMonth(accounting, { month: "2020-02", notes: "" });
    expect(await closedThrough(db)).toBe("2020-02-29");

    // 締めた月の日付では、入金も在庫の入出庫も登録できない
    await expect(payment("2020-02-10")).rejects.toThrow("2020年2月までは月次締めを済ませているため");
    await expect(adjust("2020-01-31")).rejects.toThrow("在庫の入出庫は登録・取消できません");
    expect(await db.payment.count({ where: { customerId: customer.id } })).toBe(0);
    // 締めていない日付なら登録できる
    await payment(today);

    // 解除は最後に締めた月から
    await expect(reopenMonth(accounting, { month: "2020-01", reason: "訂正" })).rejects.toThrow("2020年2月だけ");
    await reopenMonth(accounting, { month: "2020-02", reason: "訂正" });
    expect(await closedThrough(db)).toBe("2020-01-31");
    const logs = await db.auditLog.findMany({ where: { entityType: "monthlyClosing", entityLabel: { startsWith: "2020" } }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] });
    expect(logs.map((row) => row.summary)).toEqual([
      "2020年1月の月次締めを行いました",
      "2020年2月の月次締めを行いました",
      "2020年2月の月次締めを解除しました",
    ]);
    await reopenMonth(accounting, { month: "2020-01", reason: "試験の終了" });
    expect(await closedThrough(db)).toBeNull();
  });

  it("締める前に、その月の売上・請求・入金と、済ませていない仕事を数える", async () => {
    const summary = await summarizeMonth(today.slice(0, 7));
    const [sales] = await db.$queryRaw<{ amount: string }[]>`
      SELECT COALESCE(SUM(amount), 0)::text AS amount FROM sales
      WHERE date_trunc('month', sales_date) = date_trunc('month', ${today}::date)`;
    expect(summary.salesAmount.toString()).toBe(sales!.amount);
    expect(summary.through.startsWith(today.slice(0, 7))).toBe(true);
  });
});
