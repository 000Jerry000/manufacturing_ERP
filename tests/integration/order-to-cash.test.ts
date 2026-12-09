import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InvoicePdf } from "@/features/invoices/pdf";
import {
  closingBalanceOf,
  getInvoice,
  getUnbilledSales,
  listBillingTargets,
} from "@/features/invoices/queries";
import { individualInvoiceSchema } from "@/features/invoices/schema";
import * as invoices from "@/features/invoices/service";
import { allocatePaymentSchema, paymentSchema } from "@/features/payments/schema";
import * as payments from "@/features/payments/service";
import { getCreditStatus } from "@/features/sales-orders/credit";
import { cancelSalesOrder, closeSalesOrder, reopenSalesOrder } from "@/features/sales-orders/service";
import { SCRAP, salesChargeSchema, salesDiscountSchema, salesReturnSchema } from "@/features/sales/schema";
import * as salesService from "@/features/sales/service";
import * as shipments from "@/features/shipments/service";
import { toIsoDate } from "@/lib/format";
import { sum } from "@/lib/money";
import { latestClosingDate, paymentDueDate } from "@/lib/payment-terms";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { renderPdf } from "@/server/pdf/render";
import { expectReceivable } from "../support/consistency";
import {
  accounting,
  bill,
  confirmSalesOrder,
  newCustomer,
  pay,
  positionOf,
  productWarehouse,
  sales,
  ship,
  stockProduct,
  today,
  warehouse,
} from "../support/flows";

afterAll(() => db.$disconnect());

// どの得意先にも出荷できる製品
const [FIRST, SECOND] = ["P00019", "P00020"] as const;
/** 直前の月末締めと、その期間に入る日 */
const closing = latestClosingDate(today, 31);
const inPeriod = addCalendarDays(closing, -5);

beforeAll(async () => {
  for (const code of [FIRST, SECOND]) await stockProduct(code);
});

const versionOf = async (table: "shipment" | "invoice" | "payment" | "salesOrder", id: string) => {
  const row = await (db[table] as typeof db.shipment).findUniqueOrThrow({ where: { id } });
  return { id, version: row.version };
};
const orderOf = (id: string) => db.salesOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
const salesOf = (shipmentId: string) =>
  db.sale.findMany({ where: { shipmentId }, orderBy: { id: "asc" }, include: { lines: { orderBy: { lineNumber: "asc" } } } });
const invoiceOf = (id: string) => db.invoice.findUniqueOrThrow({ where: { id }, include: { taxes: true } });

/** 期間内に、指定した金額(税抜)の売上を 1 件計上する */
async function postedSale(customerId: string, unitPrice: string, quantity = "1") {
  const order = await confirmSalesOrder(customerId, [{ product: FIRST, quantity, unitPrice }], addCalendarDays(inPeriod, -10));
  const shipment = await ship(order, [quantity], inPeriod);
  return { order, shipment, sale: (await salesOf(shipment.id))[0]! };
}

describe("出荷", () => {
  it("在庫と受注残を減らし、出荷基準の得意先では売上を計上する", async () => {
    const customer = await newCustomer();
    const order = await confirmSalesOrder(customer.id, [
      { product: FIRST, quantity: "10", unitPrice: "1200.5" },
      { product: SECOND, quantity: "5", unitPrice: "800" },
    ]);
    const before = await positionOf(order.itemIds[0]!);

    await expect(ship(order, ["11"])).rejects.toThrow("受注残(10個)を超えています");
    await expect(ship(order, ["1.5"])).rejects.toThrow("整数で入力してください");
    await expect(ship(order, ["1"], addCalendarDays(today, 1))).rejects.toThrow("今日までの日付");
    const { id } = await ship(order, ["4"]);
    expect(String((await positionOf(order.itemIds[0]!)).onHand)).toBe(String(before.onHand.sub(4)));
    expect((await orderOf(order.orderId)).status).toBe("CONFIRMED");

    const [sale] = await salesOf(id);
    const unitCost = before.unitCost;
    expect(sale).toMatchObject({ type: "SALE", customerId: customer.id, reversesId: null });
    // 4 × 1200.5 = 4802。原価は、出荷した時点の在庫の評価額
    expect(String(sale!.amount)).toBe("4802");
    expect(String(sale!.cost)).toBe(String(unitCost.mul(4).toDecimalPlaces(2)));

    const rest = await ship(order, ["6", "5"]);
    expect((await orderOf(order.orderId)).status).toBe("COMPLETED");
    await expect(ship(order, ["1"])).rejects.toThrow("確定した受注だけ");

    // 取り消すと、在庫と受注残が戻り、売上は赤伝で打ち消される
    await shipments.cancelShipment(warehouse, await versionOf("shipment", rest.id), "送り先の誤り");
    const reopened = await orderOf(order.orderId);
    expect(reopened.status).toBe("CONFIRMED");
    expect(reopened.lines.map((line) => String(line.shippedQuantity)).toSorted()).toEqual(["0", "4"]);
    const pair = await salesOf(rest.id);
    expect(pair).toHaveLength(2);
    expect(pair[1]).toMatchObject({ reversesId: pair[0]!.id, salesDate: pair[0]!.salesDate });
    expect(String(sum(pair.map((row) => row.amount)))).toBe("0");
    expect(String(sum(pair.map((row) => row.cost)))).toBe("0");
    expect(String((await positionOf(order.itemIds[0]!)).onHand)).toBe(String(before.onHand.sub(4)));
    await expect(
      shipments.cancelShipment(warehouse, await versionOf("shipment", rest.id), "もう一度"),
    ).rejects.toThrow("既に取り消しています");
  });

  it("在庫が足りなければ、何も記録しない", async () => {
    const customer = await newCustomer();
    const order = await confirmSalesOrder(customer.id, [{ product: FIRST, quantity: "99999" }]);
    await expect(ship(order, ["99999"])).rejects.toThrow("在庫が不足しています");
    expect(await db.shipment.count({ where: { salesOrderId: order.orderId } })).toBe(0);
    expect(String((await orderOf(order.orderId)).lines[0]!.shippedQuantity)).toBe("0");
  });

  it("同時に出荷しても、受注数を超えない", async () => {
    const customer = await newCustomer();
    const order = await confirmSalesOrder(customer.id, [{ product: FIRST, quantity: "10" }]);
    const results = await Promise.allSettled([ship(order, ["6"]), ship(order, ["6"]), ship(order, ["6"])]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(String((await orderOf(order.orderId)).lines[0]!.shippedQuantity)).toBe("6");
  });

  it("残りを打ち切ると受注残がなくなり、出荷を取り消すと元に戻る", async () => {
    const customer = await newCustomer();
    const order = await confirmSalesOrder(customer.id, [{ product: FIRST, quantity: "10", unitPrice: "1000" }]);
    await expect(closeSalesOrder(sales, await versionOf("salesOrder", order.orderId), "不要")).rejects.toThrow(
      "まだ出荷していません",
    );
    const { id } = await ship(order, ["7"]);
    await closeSalesOrder(sales, await versionOf("salesOrder", order.orderId), "設計変更");
    expect(await orderOf(order.orderId)).toMatchObject({ status: "COMPLETED", closeReason: "設計変更" });
    expect(String((await getCreditStatus(db, customer.id)).openOrders)).toBe("0");
    await shipments.cancelShipment(warehouse, await versionOf("shipment", id), "誤り");
    expect(await orderOf(order.orderId)).toMatchObject({ status: "CONFIRMED", closeReason: "" });
  });
});

describe("検収・返品・値引", () => {
  it("検収基準の得意先では、検収した日に売上を計上する", async () => {
    const customer = await newCustomer({ salesRecognition: "ACCEPTANCE" });
    const order = await confirmSalesOrder(
      customer.id,
      [{ product: FIRST, quantity: "10", unitPrice: "1000" }],
      addCalendarDays(today, -10),
    );
    const { id } = await ship(order, ["10"], addCalendarDays(today, -5));
    expect(await salesOf(id)).toHaveLength(0);
    // 検収を待っている間も、与信は使用中になる
    expect(await getCreditStatus(db, customer.id)).toMatchObject({ openOrders: sum([0]), unbilled: sum([11000]) });

    const accept = async (acceptedOn: string) =>
      salesService.acceptShipment(accounting, { ...(await versionOf("shipment", id)), acceptedOn });
    await expect(accept(addCalendarDays(today, -6))).rejects.toThrow("出荷日以降");
    const acceptedOn = addCalendarDays(today, -2);
    await accept(acceptedOn);
    const [sale] = await salesOf(id);
    expect(toIsoDate(sale!.salesDate)).toBe(acceptedOn);
    expect(String(sale!.amount)).toBe("10000");
    expect(sale!.cost.gt(0)).toBe(true);
    await expect(accept(today)).rejects.toThrow("検収待ちの出荷ではありません");
    await expect(shipments.cancelShipment(warehouse, await versionOf("shipment", id), "誤り")).rejects.toThrow(
      "先に検収を取り消してください",
    );

    await salesService.cancelAcceptance(accounting, await versionOf("shipment", id), "数の確認中");
    await accept(today);
    const posted = await salesOf(id);
    expect(posted).toHaveLength(3);
    expect(String(sum(posted.map((row) => row.amount)))).toBe("10000");
  });

  it("返品は数と在庫を戻し、値引は残りの金額までしか登録できない", async () => {
    const customer = await newCustomer();
    const { sale } = await postedSale(customer.id, "333.33", "10");
    const itemId = sale.lines[0]!.itemId!;
    const stock = (await positionOf(itemId)).onHand;
    const giveBack = (quantity: string, warehouseId = productWarehouse.id) =>
      salesService.createSalesReturn(
        accounting,
        salesReturnSchema.parse({
          originalId: sale.id,
          salesDate: today,
          warehouseId,
          reason: "寸法違い",
          lines: [{ saleLineId: sale.lines[0]!.id, quantity }],
        }),
      );
    const discount = (amount: string, taxRate = "10") =>
      salesService.createSalesDiscount(
        accounting,
        salesDiscountSchema.parse({ originalId: sale.id, salesDate: today, amount, taxRate, reason: "納期遅れ" }),
      );

    // 売上は 3,333 円。3 個の返品は 999 円、残り 7 個を返品すると 2,334 円で 0 円になる
    await expect(giveBack("11")).rejects.toThrow("返品できる数(10個)を超えています");
    const first = await db.sale.findUniqueOrThrow({ where: { id: (await giveBack("3")).id } });
    expect(String(first.amount)).toBe("-999");
    expect(String((await positionOf(itemId)).onHand)).toBe(String(stock.add(3)));
    await expect(discount("2335")).rejects.toThrow("残り 2,334円");
    await expect(discount("1", "8")).rejects.toThrow("残り 0円");
    const discounted = await discount("334");
    await expect(giveBack("7")).rejects.toThrow("先に値引を取り消してください");
    await salesService.cancelAdjustment(accounting, discounted.id, "金額の誤り");
    const scrapped = await db.sale.findUniqueOrThrow({ where: { id: (await giveBack("7", SCRAP)).id } });
    expect(String(scrapped.amount)).toBe("-2334");
    // 廃棄した分は在庫に戻らず、原価も残る
    expect(String(scrapped.cost)).toBe("0");
    expect(String((await positionOf(itemId)).onHand)).toBe(String(stock.add(3)));

    await expect(
      db.$transaction((tx) => salesService.reverseSale(tx, accounting, sale.id, "誤り")),
    ).rejects.toThrow("先にそちらを取り消してください");
    await salesService.cancelAdjustment(accounting, first.id, "返品の取りやめ");
    expect(String((await positionOf(itemId)).onHand)).toBe(String(stock));
    await expect(salesService.cancelAdjustment(accounting, first.id, "もう一度")).rejects.toThrow("既に取り消しています");
    await expect(salesService.cancelAdjustment(accounting, sale.id, "誤り")).rejects.toThrow(
      "出荷または検収を取り消すと",
    );
  });

  it("代わりの品を出荷する返品は、受注残に戻し、返品を取り消すと元に戻す", async () => {
    const customer = await newCustomer();
    const order = await confirmSalesOrder(customer.id, [{ product: FIRST, quantity: "5", unitPrice: "1000" }], addCalendarDays(inPeriod, -10));
    const [sale] = await salesOf((await ship(order, ["5"], inPeriod)).id);
    const giveBack = (originalId: string, saleLineId: string, quantity: string) =>
      salesService.createSalesReturn(
        accounting,
        salesReturnSchema.parse({
          originalId,
          salesDate: today,
          warehouseId: productWarehouse.id,
          reason: "傷があった",
          reship: "YES",
          lines: [{ saleLineId, quantity }],
        }),
      );
    expect((await orderOf(order.orderId)).status).toBe("COMPLETED");
    const returned = await giveBack(sale!.id, sale!.lines[0]!.id, "2");
    let current = await orderOf(order.orderId);
    expect([current.status, String(current.lines[0]!.shippedQuantity)]).toEqual(["CONFIRMED", "3"]);
    expect(await db.sale.findUniqueOrThrow({ where: { id: returned.id } })).toMatchObject({ reopensOrder: true });

    // 代わりの品は、同じ受注から出荷して、もう一度売上にする
    const replacement = await ship(order, ["2"]);
    expect((await orderOf(order.orderId)).status).toBe("COMPLETED");
    await expect(salesService.cancelAdjustment(accounting, returned.id, "誤り")).rejects.toThrow(
      "代わりの品を既に出荷しているため",
    );
    await shipments.cancelShipment(warehouse, await versionOf("shipment", replacement.id), "誤り");
    await salesService.cancelAdjustment(accounting, returned.id, "返品の取りやめ");
    current = await orderOf(order.orderId);
    expect([current.status, String(current.lines[0]!.shippedQuantity)]).toEqual(["COMPLETED", "5"]);

    // 残りを打ち切った受注では、代わりの品の出荷に使えない
    const partial = await confirmSalesOrder(customer.id, [{ product: FIRST, quantity: "5", unitPrice: "1000" }], addCalendarDays(inPeriod, -10));
    const [first] = await salesOf((await ship(partial, ["3"], inPeriod)).id);
    await closeSalesOrder(sales, await versionOf("salesOrder", partial.orderId), "残りは不要");
    await expect(giveBack(first!.id, first!.lines[0]!.id, "1")).rejects.toThrow("新しい受注で出荷してください");
  });

  it("追加請求と増額は、出荷によらずに売上にして請求に入れ、受注や出荷の取消を止める", async () => {
    const customer = await newCustomer();
    const orderDate = addCalendarDays(inPeriod, -10);
    const order = await confirmSalesOrder(customer.id, [{ product: FIRST, quantity: "2", unitPrice: "1000" }], orderDate);
    const charge = (input: Record<string, string> = {}) =>
      salesService.createSalesCharge(
        accounting,
        salesChargeSchema.parse({
          salesOrderId: order.orderId,
          originalId: "",
          salesDate: inPeriod,
          name: "金型代",
          quantity: "1",
          unit: "式",
          unitPrice: "50000",
          taxRate: "10",
          reason: "専用の金型を製作",
          ...input,
        }),
      );

    await expect(charge({ salesDate: addCalendarDays(orderDate, -1) })).rejects.toThrow("受注日以降の日付");
    await expect(charge({ salesDate: addCalendarDays(today, 1) })).rejects.toThrow("今日までの日付");
    await expect(charge({ quantity: "0.001", unitPrice: "0.01" })).rejects.toThrow("1 円以上");
    // 型代は出荷の前でも売上にでき、原価は持たない
    const mold = await db.sale.findUniqueOrThrow({ where: { id: (await charge()).id } });
    expect(mold).toMatchObject({ type: "CHARGE", shipmentId: null, salesOrderId: order.orderId });
    expect([mold.amount, mold.cost].map(String)).toEqual(["50000", "0"]);
    for (const run of [
      async () => cancelSalesOrder(sales, await versionOf("salesOrder", order.orderId), "誤り"),
      async () => reopenSalesOrder(sales, await versionOf("salesOrder", order.orderId)),
    ]) {
      await expect(run()).rejects.toThrow(`追加請求「${mold.number}」を計上しているため`);
    }

    // 出荷した売上の単価を訂正する増額。ほかの受注の売上には付けられない
    const shipment = await ship(order, ["2"], inPeriod);
    const [sale] = await salesOf(shipment.id);
    const other = await postedSale(customer.id, "100");
    await expect(charge({ originalId: other.sale.id })).rejects.toThrow("受注と一致しません");
    await expect(charge({ originalId: sale!.id, salesDate: addCalendarDays(inPeriod, -1) })).rejects.toThrow(
      "売上の計上日以降の日付",
    );
    const increase = await charge({ originalId: sale!.id, name: "単価訂正", quantity: "2", unitPrice: "150" });
    expect(await db.sale.findUniqueOrThrow({ where: { id: increase.id } })).toMatchObject({
      type: "CHARGE",
      shipmentId: shipment.id,
      originalId: sale!.id,
    });
    await expect(shipments.cancelShipment(warehouse, await versionOf("shipment", shipment.id), "誤り")).rejects.toThrow(
      "先にそちらを取り消してください",
    );

    // 締めの請求には、型代、売上、増額、ほかの売上がすべて入る
    const invoice = await invoiceOf(await bill(customer.id, closing));
    expect([invoice.subtotal, invoice.taxAmount, invoice.totalAmount].map(String)).toEqual(["52400", "5240", "57640"]);
    await expectReceivable(customer.id, "57640");
    await expect(salesService.cancelAdjustment(accounting, mold.id, "誤り")).rejects.toThrow("請求「");

    // 請求を取り消せば、追加請求を取り消して、出荷と受注も取り消せる
    await invoices.cancelInvoice(accounting, await versionOf("invoice", invoice.id), "金額の誤り");
    await salesService.cancelAdjustment(accounting, increase.id, "単価の誤り");
    await salesService.cancelAdjustment(accounting, mold.id, "型代は別の受注で請求");
    await expect(salesService.cancelAdjustment(accounting, mold.id, "もう一度")).rejects.toThrow("既に取り消しています");
    await shipments.cancelShipment(warehouse, await versionOf("shipment", shipment.id), "誤り");
    await cancelSalesOrder(sales, await versionOf("salesOrder", order.orderId), "誤り");
    expect((await getUnbilledSales(customer.id))!.sales.map((row) => row.id)).toEqual([other.sale.id]);
    await expectReceivable(customer.id, "0");
  });

  it("受注の値引率を、出荷ごとの売上、返品、請求の明細まで引き継ぐ", async () => {
    const customer = await newCustomer();
    // 999 円 × 10 個の 5% 引きは 9,490.5 円。受注では 9,490 円になる
    const order = await confirmSalesOrder(
      customer.id,
      [{ product: FIRST, quantity: "10", unitPrice: "999", discountRate: "5" }],
      addCalendarDays(inPeriod, -10),
    );
    expect(String((await orderOf(order.orderId)).subtotal)).toBe("9490");
    expect(String((await getCreditStatus(db, customer.id)).openOrders)).toBe("10439");

    const [first] = await salesOf((await ship(order, ["4"], inPeriod)).id);
    const [second] = await salesOf((await ship(order, ["6"], inPeriod)).id);
    expect([first!, second!].map((sale) => [String(sale.lines[0]!.discountRate), String(sale.amount)])).toEqual([
      ["5", "3796"],
      ["5", "5694"],
    ]);

    const returned = await salesService.createSalesReturn(
      accounting,
      salesReturnSchema.parse({
        originalId: second!.id,
        salesDate: inPeriod,
        warehouseId: SCRAP,
        reason: "きず",
        lines: [{ saleLineId: second!.lines[0]!.id, quantity: "2" }],
      }),
    );
    expect(String((await db.sale.findUniqueOrThrow({ where: { id: returned.id } })).amount)).toBe("-1898");

    const invoice = (await getInvoice(await bill(customer.id, closing)))!;
    expect(String(invoice.subtotal)).toBe("7592");
    expect(invoice.lines.map((line) => [String(line.unitPrice), String(line.discountRate), String(line.amount)])).toEqual([
      ["999", "5", "3796"],
      ["999", "5", "5694"],
      ["999", "5", "-1898"],
    ]);
  });

  it("売上と売掛金の台帳は、SQL でも変更・削除できない", async () => {
    const customer = await newCustomer();
    const { sale } = await postedSale(customer.id, "1000");
    await bill(customer.id, closing);
    await expect(db.sale.update({ where: { id: sale.id }, data: { amount: 1 } })).rejects.toThrow();
    await expect(db.saleLine.deleteMany({ where: { saleId: sale.id } })).rejects.toThrow();
    await expect(db.receivableEntry.deleteMany({ where: { customerId: customer.id } })).rejects.toThrow();
  });
});

describe("請求", () => {
  it("締日までの売上をまとめ、消費税は税率ごとに 1 回だけ丸める", async () => {
    const customer = await newCustomer();
    // 3 件の 115 円を別々に丸めると 11 × 3 = 33 円、まとめると 34 円になる
    for (const price of ["115", "115", "115"]) await postedSale(customer.id, price);
    const order = await confirmSalesOrder(
      customer.id,
      [{ product: SECOND, quantity: "1", unitPrice: "990", taxRate: "8" }],
      addCalendarDays(inPeriod, -10),
    );
    await ship(order, ["1"], inPeriod);
    // 締日のあとの売上は含めない
    const next = await confirmSalesOrder(customer.id, [{ product: FIRST, quantity: "1", unitPrice: "5000" }]);
    await ship(next, ["1"], today);

    const target = (await listBillingTargets(today)).find((row) => row.customerId === customer.id);
    const isSameDay = closing === today;
    expect(target).toMatchObject({ closingDate: closing, saleCount: isSameDay ? 5 : 4 });
    if (isSameDay) return;

    const id = await bill(customer.id, closing);
    const invoice = await invoiceOf(id);
    expect(String(invoice.subtotal)).toBe("1335");
    expect(
      invoice.taxes.toSorted((a, b) => b.taxRate - a.taxRate).map((row) => [row.taxRate, String(row.taxableAmount), String(row.taxAmount)]),
    ).toEqual([
      [10, "345", "34"],
      [8, "990", "79"],
    ]);
    expect(String(invoice.totalAmount)).toBe("1448");
    expect(String(target!.totalAmount)).toBe("1448");
    expect(toIsoDate(invoice.dueDate)).toBe(paymentDueDate(closing, customer));
    await expectReceivable(customer.id, "1448");
    expect((await listBillingTargets(today)).some((row) => row.customerId === customer.id)).toBe(false);
    await expect(bill(customer.id, closing)).rejects.toThrow("締めの請求");
    const credit = await getCreditStatus(db, customer.id);
    expect([credit.receivable, credit.unbilled, credit.used].map(String)).toEqual(["1448", "5500", "6948"]);
  });

  it("締日でない日や、返品が上回る月は請求できない", async () => {
    const customer = await newCustomer({ closingDay: 20 });
    await postedSale(customer.id, "1000");
    await expect(bill(customer.id, addCalendarDays(latestClosingDate(today, 20), -1))).rejects.toThrow("締日が変更");

    const returned = await newCustomer();
    const { sale } = await postedSale(returned.id, "1000");
    await bill(returned.id, closing);
    await salesService.createSalesReturn(
      accounting,
      salesReturnSchema.parse({
        originalId: sale.id,
        salesDate: today,
        warehouseId: SCRAP,
        reason: "不良",
        lines: [{ saleLineId: sale.lines[0]!.id, quantity: "1" }],
      }),
    );
    // 次の締日を迎えたとして確認する
    const nextClosing = addCalendarDays(today, 40);
    const target = (await listBillingTargets(nextClosing)).find((row) => row.customerId === returned.id);
    expect(target).toMatchObject({ isNegative: true, totalAmount: sum([-1100]) });
  });

  it("請求したあとで得意先や自社の情報を変えても、請求書の内容は変わらない", async () => {
    const customer = await newCustomer({ name: "株式会社旧社名", address: "東京都架空区 旧住所" });
    const { sale, shipment } = await postedSale(customer.id, "333.33", "3");
    const id = await bill(customer.id, closing);
    const company = await db.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    const printed = async () => JSON.stringify(InvoicePdf({ invoice: (await getInvoice(id))! }).props);
    const before = await printed();

    await db.customer.update({ where: { id: customer.id }, data: { name: "株式会社新社名", address: "新住所" } });
    await db.companySetting.update({
      where: { id: 1 },
      data: { name: "移転した会社", address: "移転先", bankAccountNumber: "9999999", invoiceRegistrationNumber: "T9999999999999" },
    });
    try {
      const invoice = (await getInvoice(id))!;
      expect(invoice).toMatchObject({
        customerName: "株式会社旧社名",
        customerAddress: "東京都架空区 旧住所",
        issuerName: company.name,
        issuerAddress: company.address,
        issuerRegistrationNumber: company.invoiceRegistrationNumber,
      });
      expect(invoice.bankAccount).toContain(company.bankAccountNumber);
      expect(invoice.lines).toMatchObject([
        { lineNumber: 1, saleLineId: sale.lines[0]!.id, saleType: "SALE", shipmentNumber: shipment.number, taxRate: 10 },
      ]);
      expect(String(invoice.lines[0]!.amount)).toBe(String(invoice.subtotal));
      expect(await printed()).toBe(before);
    } finally {
      await db.companySetting.update({ where: { id: 1 }, data: company });
    }

    const { id: lineId } = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: id } });
    await expect(db.invoiceLine.update({ where: { id: lineId }, data: { amount: 1 } })).rejects.toThrow(
      "登録済みの記録(invoice_lines)",
    );
    await expect(db.invoice.update({ where: { id }, data: { totalAmount: 1 } })).rejects.toThrow(
      "登録済みの記録(invoices)",
    );
    await expect(db.invoice.update({ where: { id }, data: { customerName: "書き換え" } })).rejects.toThrow(
      "登録済みの記録(invoices)",
    );
  });

  it("請求した売上は取り消せず、請求を取り消すと作り直せる", async () => {
    const customer = await newCustomer();
    const { shipment, sale } = await postedSale(customer.id, "1000");
    const id = await bill(customer.id, closing);
    await expect(shipments.cancelShipment(warehouse, await versionOf("shipment", shipment.id), "誤り")).rejects.toThrow(
      "請求を取り消すか、返品・値引を登録してください",
    );
    await invoices.cancelInvoice(accounting, await versionOf("invoice", id), "単価の誤り");
    await expectReceivable(customer.id, "0");
    const recreated = await bill(customer.id, closing);
    await expectReceivable(customer.id, "1100");
    // 取り消した請求の内容も残る
    expect(await db.invoiceSale.findMany({ where: { saleId: sale.id }, orderBy: { isActive: "asc" } })).toMatchObject([
      { invoiceId: id, isActive: false },
      { invoiceId: recreated, isActive: true },
    ]);
    await expect(
      db.invoiceSale.update({ where: { invoiceId_saleId: { invoiceId: id, saleId: sale.id } }, data: { isActive: true } }),
    ).rejects.toThrow();
  });

  it("請求の作成と出荷の取消が重なっても、取り消した売上を請求しない", async () => {
    const customer = await newCustomer();
    const { shipment } = await postedSale(customer.id, "1000");
    await postedSale(customer.id, "2000");
    const target = await versionOf("shipment", shipment.id);
    const [billed, cancelled] = await Promise.allSettled([
      bill(customer.id, closing),
      shipments.cancelShipment(warehouse, target, "誤り"),
    ]);
    expect(billed.status).toBe("fulfilled");
    const invoice = await db.invoice.findFirstOrThrow({ where: { customerId: customer.id } });
    expect(String(invoice.subtotal)).toBe(cancelled.status === "fulfilled" ? "2000" : "3000");
  });
});

describe("都度請求", () => {
  const billIndividually = (customerId: string, saleIds: string[], dates: Partial<Record<"issueDate" | "dueDate", string>> = {}) =>
    invoices.createIndividualInvoice(
      accounting,
      individualInvoiceSchema.parse({
        customerId,
        issueDate: today,
        dueDate: addCalendarDays(today, 10),
        notes: "",
        saleIds,
        ...dates,
      }),
    );

  it("選んだ売上だけを請求し、残りは締めの請求に入れる", async () => {
    const customer = await newCustomer();
    const [first, second, third] = [
      await postedSale(customer.id, "115"),
      await postedSale(customer.id, "115"),
      await postedSale(customer.id, "2000"),
    ];
    const { id } = await billIndividually(customer.id, [first.sale.id, second.sale.id]);
    const invoice = await invoiceOf(id);
    expect(invoice).toMatchObject({ billingType: "INDIVIDUAL" });
    expect([invoice.subtotal, invoice.taxAmount, invoice.totalAmount, invoice.carriedOver].map(String)).toEqual([
      "230",
      "23",
      "253",
      "0",
    ]);
    expect(toIsoDate(invoice.dueDate)).toBe(addCalendarDays(today, 10));
    await expectReceivable(customer.id, "253");

    const unbilled = (await getUnbilledSales(customer.id))!.sales.map((sale) => sale.id);
    expect(unbilled).toEqual([third.sale.id]);
    const closed = await invoiceOf(await bill(customer.id, closing));
    expect([closed.subtotal, closed.carriedOver].map(String)).toEqual(["2000", "0"]);
    await expectReceivable(customer.id, "2453");

    // 締めの請求をしたあとでも取り消せて、入金は請求ごとに消し込める
    await pay(customer.id, "2200", [[closed.id, "2200"]]);
    await invoices.cancelInvoice(accounting, await versionOf("invoice", id), "請求先の誤り");
    await expectReceivable(customer.id, "0");
    expect((await getUnbilledSales(customer.id))!.sales).toHaveLength(2);
    const { id: recreated } = await billIndividually(customer.id, [first.sale.id]);
    expect(String((await invoiceOf(recreated)).totalAmount)).toBe("126");
  });

  it("請求済の売上、ほかの得意先の売上、計上日より前の請求日は受け付けない", async () => {
    const [customer, stranger] = [await newCustomer(), await newCustomer()];
    const { sale } = await postedSale(customer.id, "1000");
    await expect(billIndividually(stranger.id, [sale.id])).rejects.toThrow("請求済か取消済のものがあります");
    await expect(billIndividually(customer.id, [sale.id], { issueDate: addCalendarDays(inPeriod, -1) })).rejects.toMatchObject({
      fieldErrors: { issueDate: expect.stringContaining("計上日以降") },
    });
    await expect(
      billIndividually(customer.id, [sale.id], { issueDate: addCalendarDays(today, 1), dueDate: addCalendarDays(today, 5) }),
    ).rejects.toThrow("今日までの日付");
    expect(() => billIndividually(customer.id, [sale.id], { dueDate: addCalendarDays(today, -1) })).toThrow("請求日以降");
    expect(() => billIndividually(customer.id, [])).toThrow("売上を選択");

    const returned = await salesService.createSalesReturn(
      accounting,
      salesReturnSchema.parse({
        originalId: sale.id,
        salesDate: today,
        warehouseId: SCRAP,
        reason: "不良",
        lines: [{ saleLineId: sale.lines[0]!.id, quantity: "1" }],
      }),
    );
    await expect(billIndividually(customer.id, [returned.id])).rejects.toThrow("元の売上も一緒に");
    await billIndividually(customer.id, [sale.id]);
    await expect(billIndividually(customer.id, [sale.id])).rejects.toThrow("請求済か取消済のものがあります");
  });

  it("締めの請求と重なっても、同じ売上を二重に請求しない", async () => {
    const customer = await newCustomer();
    const { sale } = await postedSale(customer.id, "1000");
    const results = await Promise.allSettled([
      billIndividually(customer.id, [sale.id]),
      billIndividually(customer.id, [sale.id]),
      bill(customer.id, closing),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    await expectReceivable(customer.id, "1100");
  });
});

describe("入金", () => {
  it("締めの請求書は、前回御請求額・御入金額・繰越金額を載せ、繰越を含めて請求する", async () => {
    const customer = await newCustomer();
    const previous = latestClosingDate(addCalendarDays(closing, -1), 31);
    const older = await confirmSalesOrder(
      customer.id,
      [{ product: FIRST, quantity: "1", unitPrice: "5000" }],
      addCalendarDays(previous, -10),
    );
    await ship(older, ["1"], addCalendarDays(previous, -3));
    const first = await invoiceOf(await bill(customer.id, previous));
    expect([first.previousBilled, first.carriedOver].map(String)).toEqual(["0", "0"]);
    await pay(customer.id, "2000", [[first.id, "2000"]]);
    await postedSale(customer.id, "10000");

    const second = await invoiceOf(await bill(customer.id, closing));
    const balance = closingBalanceOf(second);
    expect(
      [balance.previousBilled, balance.received, balance.carriedOver, balance.subtotal, balance.taxAmount, balance.billed].map(
        String,
      ),
    ).toEqual(["5500", "2000", "3500", "10000", "1000", "14500"]);
    const document = InvoicePdf({ invoice: (await getInvoice(second.id))! });
    expect(Buffer.from(await renderPdf(document)).subarray(0, 5).toString()).toBe("%PDF-");
    const printed = document.props;
    expect(printed.total).toEqual({ label: "今回御請求額", value: balance.billed });
    expect(printed.summaryBoxes).toEqual([
      ["前回御請求額", "¥5,500"],
      ["御入金額", "¥2,000"],
      ["繰越金額", "¥3,500"],
      ["今回御買上額", "¥10,000"],
      ["消費税額", "¥1,000"],
      ["今回御請求額", "¥14,500"],
    ]);
    // 都度請求には、繰越の内訳を載せない
    const { sale } = await postedSale(customer.id, "100");
    const { id } = await invoices.createIndividualInvoice(
      accounting,
      individualInvoiceSchema.parse({
        customerId: customer.id,
        issueDate: today,
        dueDate: addCalendarDays(today, 10),
        notes: "",
        saleIds: [sale.id],
      }),
    );
    const individual = InvoicePdf({ invoice: (await getInvoice(id))! }).props;
    expect(individual.summaryBoxes).toBeUndefined();
    expect(String((await invoiceOf(id)).previousBilled)).toBe("0");
  });

  it("複数の請求への消込、一部入金、振込手数料、取消", async () => {
    const customer = await newCustomer();
    await postedSale(customer.id, "10000");
    const previous = latestClosingDate(addCalendarDays(closing, -1), 31);
    const older = await confirmSalesOrder(
      customer.id,
      [{ product: FIRST, quantity: "1", unitPrice: "5000" }],
      addCalendarDays(previous, -10),
    );
    await ship(older, ["1"], addCalendarDays(previous, -3));
    const first = await bill(customer.id, previous);
    const second = await bill(customer.id, closing);
    expect(String((await invoiceOf(second)).carriedOver)).toBe("5500");
    await expectReceivable(customer.id, "16500");

    await expect(pay(customer.id, "20000", [[first, "5501"]])).rejects.toThrow("未入金額(5,500円)を超えています");
    const both = await pay(customer.id, "9560", [[first, "5500"], [second, "4500"]], "440");
    expect(String((await invoiceOf(first)).paidAmount)).toBe("5500");
    expect(String((await invoiceOf(second)).paidAmount)).toBe("4500");
    await expectReceivable(customer.id, "6500");
    await expect(invoices.cancelInvoice(accounting, await versionOf("invoice", second), "誤り")).rejects.toThrow(
      "先に入金を取り消してください",
    );

    await payments.cancelPayment(accounting, await versionOf("payment", both.id), "得意先の誤り");
    expect(String((await invoiceOf(second)).paidAmount)).toBe("0");
    await expectReceivable(customer.id, "16500");
    await expect(invoices.cancelInvoice(accounting, await versionOf("invoice", first), "誤り")).rejects.toThrow(
      "新しいものから順に",
    );
  });

  it("多い入金は未消込として残し、あとから消し込める", async () => {
    const customer = await newCustomer();
    await postedSale(customer.id, "1000");
    const id = await bill(customer.id, closing);
    const { id: paymentId } = await pay(customer.id, "3000", []);
    await expectReceivable(customer.id, "-1900");
    const allocate = async (amount: string) =>
      payments.allocatePayment(
        accounting,
        allocatePaymentSchema.parse({ ...(await versionOf("payment", paymentId)), allocations: [{ invoiceId: id, amount }] }),
      );
    await allocate("600");
    await expect(allocate("501")).rejects.toThrow("未入金額(500円)");
    await allocate("500");
    expect(String((await invoiceOf(id)).paidAmount)).toBe("1100");
    await expectReceivable(customer.id, "-1900");
  });

  it("ほかの得意先の請求には消し込めず、入金額を超える消込はできない", async () => {
    const [customer, other] = [await newCustomer(), await newCustomer()];
    await postedSale(customer.id, "1000");
    const id = await bill(customer.id, closing);
    await expect(pay(other.id, "1100", [[id, "1100"]])).rejects.toThrow("請求の内容が変更されています");
    const input = {
      customerId: customer.id,
      receivedOn: today,
      method: "CASH",
      amount: "1000",
      feeAmount: "100",
      payerName: "",
      notes: "",
      allocations: [{ invoiceId: id, amount: "1101" }],
    };
    expect(paymentSchema.safeParse(input).error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "feeAmount",
      "allocations",
    ]);
  });

  it("同じ請求への入金が重なっても、二重に消し込まない", async () => {
    const customer = await newCustomer();
    await postedSale(customer.id, "1000");
    const id = await bill(customer.id, closing);
    const results = await Promise.allSettled([1, 2, 3].map(() => pay(customer.id, "1100", [[id, "1100"]])));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    await expectReceivable(customer.id, "0");
  });
});
