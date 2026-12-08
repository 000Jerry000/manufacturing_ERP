import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getInvoice, getUnbilledSales, invoiceStatusOf } from "@/features/invoices/queries";
import { orderFlow } from "@/features/sales-orders/flow";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { listSalesOfOrder } from "@/features/sales/queries";
import { latestClosingDate } from "@/lib/payment-terms";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { expectReceivable, watchConsistency } from "../../support/consistency";
import {
  accounting,
  confirmSalesOrder,
  management,
  newCustomer,
  productWarehouse,
  sales,
  ship,
  today,
  warehouse,
} from "../../support/flows";
import { race, refused, send, signedIn, submit } from "../../support/send";
import { auditOf, targetOf } from "../../support/versions";
import { newProduct, stock } from "../../support/workshop";

/** シナリオ 6: 売上の請求と、入金、消込、残高 */

const invoices = await import("@/features/invoices/actions");
const payments = await import("@/features/payments/actions");
const salesActions = await import("@/features/sales/actions");
const shipments = await import("@/features/shipments/actions");
const { GET: invoicePdf } = await import("@/app/(app)/invoices/[id]/pdf/route");

const expectConsistent = await watchConsistency();
afterAll(() => db.$disconnect());

let product: { id: string; code: string };
beforeAll(async () => {
  const id = await newProduct("請求する製品");
  await stock(id, "10000");
  product = await db.item.findUniqueOrThrow({ where: { id } });
});

/** 得意先に、10% の 62,500 円と、10% の 37,500 円 + 8% の 598 円の、2 件の売上を計上する */
async function twoSales(customerId: string) {
  const order = await confirmSalesOrder(customerId, [
    { product: product.code, quantity: "40", unitPrice: "2500" },
    { product: product.code, quantity: "3", unitPrice: "199.5", taxRate: "8" },
  ]);
  await ship(order, ["25"]);
  await ship(order, ["15", "3"]);
  const { sales: unbilled } = (await getUnbilledSales(customerId))!;
  expect(unbilled.map((row) => String(row.amount))).toEqual(["62500", "38098"]);
  return { order, saleIds: unbilled.map((row) => row.id) };
}

const invoiceInput = (customerId: string, saleIds: string[]) => ({
  customerId,
  issueDate: today,
  dueDate: addCalendarDays(today, 30),
  notes: "",
  saleIds,
});
const paymentInput = (customerId: string, amount: string, allocations: [invoiceId: string, amount: string][], feeAmount = "") => ({
  customerId,
  receivedOn: today,
  method: "TRANSFER" as const,
  amount,
  feeAmount,
  payerName: "",
  notes: "",
  allocations: allocations.map(([invoiceId, value]) => ({ invoiceId, amount: value })),
});
const stateOf = async (invoiceId: string) => {
  const invoice = (await getInvoice(invoiceId))!;
  return [invoiceStatusOf(invoice, today), String(invoice.paidAmount), String(invoice.totalAmount.sub(invoice.paidAmount))];
};

it("選んだ売上を請求し、2 回に分けて入金すると、残高と請求の状態が変わる", async () => {
  const customer = await newCustomer({ taxRounding: "FLOOR" });
  const { order, saleIds } = await twoSales(customer.id);
  await expectReceivable(customer.id, "0");
  await refused(sales, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, saleIds), "権限がありません");

  const { id } = await send(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, saleIds));
  // 消費税は税率ごとに 1 回だけ切り捨てる: 100,000 × 10% = 10,000、598 × 8% = 47
  const invoice = (await getInvoice(id))!;
  expect([invoice.subtotal, invoice.taxAmount, invoice.totalAmount].map(String)).toEqual(["100598", "10047", "110645"]);
  expect(invoice.taxes.map((row) => [row.taxRate, String(row.taxableAmount), String(row.taxAmount)])).toEqual([
    [10, "100000", "10000"],
    [8, "598", "47"],
  ]);
  expect(await stateOf(id)).toEqual(["UNPAID", "0", "110645"]);
  await expectReceivable(customer.id, "110645");
  const pdf = await signedIn(accounting, () =>
    invoicePdf(new Request(`http://localhost/invoices/${id}/pdf`), { params: Promise.resolve({ id }) }),
  );
  expect(pdf.headers.get("content-type")).toContain("application/pdf");
  expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");

  // 1 回目は 50,000 円。2 回目は、手数料 645 円を当社が負担して、60,000 円が振り込まれる
  const first = await send(accounting, payments.createPaymentAction, paymentInput(customer.id, "50000", [[id, "50000"]]));
  expect(await stateOf(id)).toEqual(["PARTIAL", "50000", "60645"]);
  await expectReceivable(customer.id, "60645");
  await refused(accounting, payments.createPaymentAction, paymentInput(customer.id, "70000", [[id, "60646"]]), "未入金額(60,645円)を超えています");
  await refused(accounting, payments.createPaymentAction, paymentInput(customer.id, "60000", [[id, "60645"]]), "超えています", "allocations");
  const second = await send(accounting, payments.createPaymentAction, paymentInput(customer.id, "60000", [[id, "60645"]], "645"));
  expect(await stateOf(id)).toEqual(["PAID", "110645", "0"]);
  await expectReceivable(customer.id, "0");
  const steps = orderFlow((await getSalesOrder(order.orderId))!, await listSalesOfOrder(order.orderId));
  expect(steps.slice(3).map((step) => step.state)).toEqual(["done", "done", "done", "done"]);

  // 入金した請求は取り消せない。入金を取り消すと、残高と状態が戻る
  const cancel = async () => ({ ...(await targetOf("invoice", id)), reason: "宛名の誤り" });
  await refused(accounting, invoices.cancelInvoiceAction, await cancel(), "先に入金を取り消してください");
  await send(accounting, payments.cancelPaymentAction, { ...(await targetOf("payment", second.id)), reason: "口座の誤り" });
  expect(await stateOf(id)).toEqual(["PARTIAL", "50000", "60645"]);
  await expectReceivable(customer.id, "60645");
  await send(accounting, payments.cancelPaymentAction, { ...(await targetOf("payment", first.id)), reason: "口座の誤り" });
  await send(accounting, invoices.cancelInvoiceAction, await cancel());
  await expectReceivable(customer.id, "0");

  // 取り消した請求も入金も残り、同じ売上を、もう一度請求できる
  const again = await send(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, saleIds));
  expect(again.id).not.toBe(id);
  expect(await db.invoice.count({ where: { customerId: customer.id } })).toBe(2);
  expect(await db.payment.count({ where: { customerId: customer.id } })).toBe(2);
  expect((await auditOf(id)).length).toBeGreaterThanOrEqual(2);
  await expectReceivable(customer.id, "110645");
  await expectConsistent();
});

describe("二重の請求", () => {
  it("同じ売上を 2 人が同時に請求しても、請求は 1 件だけになる", async () => {
    const customer = await newCustomer();
    const { saleIds } = await twoSales(customer.id);
    const { done, reasons } = await race(
      submit(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, saleIds)),
      submit(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, saleIds.slice(0, 1))),
      submit(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, saleIds.slice(1))),
    );
    // 2 件の売上のどちらも、1 つの請求にしか含まれない
    expect(done.length).toBeGreaterThanOrEqual(1);
    expect(reasons.length).toBeGreaterThanOrEqual(1);
    const links = await db.invoiceSale.groupBy({ by: ["saleId"], where: { saleId: { in: saleIds } }, _count: true });
    expect(links.every((row) => row._count === 1)).toBe(true);
    await expectConsistent();
  });

  it("締め請求と都度請求を同時に作っても、同じ売上を 2 回請求しない", async () => {
    const customer = await newCustomer({ closingDay: 31 });
    const closingDate = latestClosingDate(today, 31);
    const soldOn = addCalendarDays(closingDate, -5);
    const order = await confirmSalesOrder(customer.id, [{ product: product.code, quantity: "10", unitPrice: "1000" }], soldOn);
    await ship(order, ["10"], soldOn);
    const [sale] = (await getUnbilledSales(customer.id))!.sales;
    const closing = { issueDate: today, notes: "", targets: [{ customerId: customer.id, closingDate }] };
    const results = await Promise.all([
      submit(accounting, invoices.createInvoicesAction, closing),
      submit(accounting, invoices.createInvoicesAction, closing),
      submit(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, [sale!.id])),
    ]);
    expect(results.filter((row) => row.ok)).toHaveLength(1);
    await expectReceivable(customer.id, "11000");
    await expectConsistent();
  });

  it("請求した出荷は取り消せず、返品は、次の請求から差し引く", async () => {
    const customer = await newCustomer();
    const { saleIds } = await twoSales(customer.id);
    await send(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, saleIds.slice(0, 1)));
    const billed = await db.sale.findUniqueOrThrow({ where: { id: saleIds[0]! }, include: { lines: true } });
    const cancel = { ...(await targetOf("shipment", billed.shipmentId!)), reason: "誤り" };
    await refused(warehouse, shipments.cancelShipmentAction, cancel, "請求");
    const returned = await send(accounting, salesActions.createSalesReturnAction, {
      originalId: billed.id,
      salesDate: today,
      warehouseId: productWarehouse.id,
      reason: "寸法違い",
      lines: [{ saleLineId: billed.lines[0]!.id, quantity: "5" }],
    });
    // 38,098 円から、返品の 12,500 円を引く: 25,000 × 10% = 2,500、598 × 8% = 47
    const next = await send(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, [saleIds[1]!, returned.id]));
    const invoice = (await getInvoice(next.id))!;
    expect([invoice.subtotal, invoice.taxAmount, invoice.totalAmount].map(String)).toEqual(["25598", "2547", "28145"]);
    await expectReceivable(customer.id, String(68_750 + 28_145));
    await expectConsistent();
  });
});

describe("消込", () => {
  it("同じ請求への入金を 2 人が同時に登録しても、請求額を超えて消し込まない", async () => {
    const customer = await newCustomer({ taxRounding: "FLOOR" });
    const { saleIds } = await twoSales(customer.id);
    const { id } = await send(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, saleIds));
    const input = paymentInput(customer.id, "110645", [[id, "110645"]]);
    const { done, reasons } = await race(...[1, 2].map(() => submit(accounting, payments.createPaymentAction, input)));
    expect(done).toHaveLength(1);
    expect(reasons[0]).toContain("未入金額");
    expect(await stateOf(id)).toEqual(["PAID", "110645", "0"]);
    expect(await db.payment.count({ where: { customerId: customer.id } })).toBe(1);
    await expectReceivable(customer.id, "0");
    await expectConsistent();
  });

  it("請求より先に届いた入金は、あとから 2 つの請求に分けて消し込める", async () => {
    const customer = await newCustomer({ taxRounding: "FLOOR" });
    const other = await newCustomer();
    const { id: paymentId } = await send(accounting, payments.createPaymentAction, paymentInput(customer.id, "80000", []));
    await expectReceivable(customer.id, "-80000");
    const { saleIds } = await twoSales(customer.id);
    const bills: { id: string }[] = [];
    for (const saleId of saleIds) {
      bills.push(await send(accounting, invoices.createIndividualInvoiceAction, invoiceInput(customer.id, [saleId])));
    }
    // 請求は 68,750 円と 41,895 円(38,098 + 3,750 + 47)。残りの 30,645 円は、未入金のまま
    const allocate = async (amounts: string[]) => ({
      ...(await targetOf("payment", paymentId)),
      allocations: bills.map((row, index) => ({ invoiceId: row.id, amount: amounts[index]! })),
    });
    await refused(accounting, payments.allocatePaymentAction, await allocate(["68750", "11251"]), "未消込の金額(80,000円)を超えています");
    const foreign = await twoSales(other.id);
    const otherBill = await send(accounting, invoices.createIndividualInvoiceAction, invoiceInput(other.id, foreign.saleIds));
    const misdirected = { ...(await targetOf("payment", paymentId)), allocations: [{ invoiceId: otherBill.id, amount: "100" }] };
    await refused(accounting, payments.allocatePaymentAction, misdirected, "請求の内容が変更されています");
    await send(accounting, payments.allocatePaymentAction, await allocate(["68750", "11250"]));
    expect([await stateOf(bills[0]!.id), await stateOf(bills[1]!.id)]).toEqual([
      ["PAID", "68750", "0"],
      ["PARTIAL", "11250", "30645"],
    ]);
    await expectReceivable(customer.id, "30645");
    await expectConsistent();
  });
});

it("金額の誤り、先の日付、権限のない人による請求と入金を断る", async () => {
  const customer = await newCustomer();
  const { saleIds } = await twoSales(customer.id);
  const tomorrow = addCalendarDays(today, 1);
  const bill = invoiceInput(customer.id, saleIds);
  await refused(accounting, invoices.createIndividualInvoiceAction, { ...bill, saleIds: [] }, "請求する売上", "saleIds");
  await refused(accounting, invoices.createIndividualInvoiceAction, { ...bill, issueDate: tomorrow }, "今日までの日付", "issueDate");
  await refused(accounting, invoices.createIndividualInvoiceAction, { ...bill, dueDate: addCalendarDays(today, -1) }, "請求日以降", "dueDate");
  await refused(accounting, invoices.createIndividualInvoiceAction, { ...bill, customerId: (await newCustomer()).id }, "請求済か取消済");
  for (const amount of ["", "0", "-1000", "100.5", "abc"]) {
    await refused(accounting, payments.createPaymentAction, paymentInput(customer.id, amount, []), "入力してください", "amount");
  }
  const payment = paymentInput(customer.id, "1000", []);
  await refused(accounting, payments.createPaymentAction, { ...payment, receivedOn: tomorrow }, "今日までの日付", "receivedOn");
  await refused(management, payments.createPaymentAction, payment, "権限がありません");
  expect(await db.payment.count({ where: { customerId: customer.id } })).toBe(0);
  expect(await db.invoice.count({ where: { customerId: customer.id } })).toBe(0);
  await expectConsistent();
});
