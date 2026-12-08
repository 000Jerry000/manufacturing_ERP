import { afterAll, beforeAll, expect, it } from "vitest";
import { getQuotation } from "@/features/quotations/queries";
import { orderFlow } from "@/features/sales-orders/flow";
import { salesOrderFormPropsFromQuotation } from "@/features/sales-orders/form-values";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { EMPTY_LINE } from "@/lib/document-lines";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { watchConsistency } from "../../support/consistency";
import { management, newCustomer, sales, today } from "../../support/flows";
import { race, refused, send, signedIn, submit } from "../../support/send";
import { auditOf, targetOf } from "../../support/versions";
import { newProduct } from "../../support/workshop";

/** シナリオ 1: 見積から受注まで */

const quotations = await import("@/features/quotations/actions");
const orders = await import("@/features/sales-orders/actions");
const { GET: quotationPdf } = await import("@/app/(app)/quotations/[id]/pdf/route");

const expectConsistent = await watchConsistency();
afterAll(() => db.$disconnect());

let products: string[];
beforeAll(async () => {
  products = [await newProduct("駆動軸"), await newProduct("軸受カバー"), await newProduct("点検口のふた")];
});

const customer = await newCustomer({ taxRounding: "FLOOR", creditLimit: 500_000 });

/** 100,000 円(10%)、5% 引きで 2,216 円(10%)、598 円(8%)の 3 行 */
const quotationInput = (customerId = customer.id) => ({
  customerId,
  salesRepId: "",
  subject: "搬送装置の部品",
  inquiryDate: today,
  inquiryNotes: "",
  issueDate: today,
  validUntil: addCalendarDays(today, 30),
  deliveryTerms: "受注後 4 週間",
  deliveryPlace: "",
  paymentTerms: "",
  notes: "",
  internalNotes: "",
  lines: [
    { ...EMPTY_LINE, itemId: products[0]!, quantity: "40", unit: "個" as const, unitPrice: "2500" },
    { ...EMPTY_LINE, itemId: products[1]!, quantity: "7", unit: "個" as const, unitPrice: "333.33", discountRate: "5" },
    { ...EMPTY_LINE, itemId: products[2]!, quantity: "3", unit: "個" as const, unitPrice: "199.5", taxRate: "8" },
  ],
});

async function submittedQuotation(customerId?: string) {
  const { id } = await send(sales, quotations.createQuotationAction, quotationInput(customerId));
  await send(sales, quotations.requestQuotationApprovalAction, await targetOf("quotation", id));
  await send(management, quotations.approveQuotationAction, await targetOf("quotation", id));
  await send(sales, quotations.submitQuotationAction, { ...(await targetOf("quotation", id)), submittedOn: today });
  return id;
}

/** 「受注にする」を押したときの画面の初期値に、納期を入れたもの */
async function orderInput(quotationId: string) {
  const { defaultValues } = salesOrderFormPropsFromQuotation((await getQuotation(quotationId))!);
  return { ...defaultValues, lines: defaultValues.lines.map((line) => ({ ...line, dueDate: addCalendarDays(today, 28) })) };
}

const flowOf = async (id: string) => orderFlow((await getSalesOrder(id))!, []).map((step) => [step.label, step.state]);

it("見積を作り、承認を受けて提出し、同じ内容の受注にして確定する", async () => {
  const { id } = await send(sales, quotations.createQuotationAction, quotationInput());
  const draft = (await getQuotation(id))!;
  expect(draft.lines.map((line) => String(line.amount))).toEqual(["100000", "2216", "598"]);
  // 消費税は税率ごとに 1 回だけ切り捨てる: 102,216 × 10% = 10,221、598 × 8% = 47
  expect([draft.subtotal, draft.taxAmount, draft.totalAmount].map(String)).toEqual(["102814", "10268", "113082"]);

  // 承認前の見積は、受注にできない。営業は、自分で承認できない
  await refused(sales, orders.createSalesOrderAction, await orderInput(id), "受注にできるのは、承認済または提出済の見積だけです");
  await refused(sales, quotations.approveQuotationAction, await targetOf("quotation", id), "権限がありません");
  await refused(management, quotations.approveQuotationAction, await targetOf("quotation", id), "承認待ち");

  await send(sales, quotations.requestQuotationApprovalAction, await targetOf("quotation", id));
  const changed = { ...(await targetOf("quotation", id)), values: quotationInput() };
  await refused(sales, quotations.updateQuotationAction, changed, "編集できます");
  await send(management, quotations.approveQuotationAction, await targetOf("quotation", id));
  await send(sales, quotations.submitQuotationAction, { ...(await targetOf("quotation", id)), submittedOn: today });
  const pdf = await signedIn(sales, () =>
    quotationPdf(new Request(`http://localhost/quotations/${id}/pdf`), { params: Promise.resolve({ id }) }),
  );
  expect([pdf.status, Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()]).toEqual([200, "%PDF-"]);

  const order = await send(sales, orders.createSalesOrderAction, await orderInput(id));
  const created = (await getSalesOrder(order.id))!;
  expect(created.quotation).toMatchObject({ id, number: draft.number });
  expect(created.lines.map((line) => [line.itemId, String(line.quantity), String(line.amount)])).toEqual(
    draft.lines.map((line) => [line.itemId, String(line.quantity), String(line.amount)]),
  );
  expect([created.subtotal, created.taxAmount, created.totalAmount].map(String)).toEqual(["102814", "10268", "113082"]);
  expect(await flowOf(order.id)).toContainEqual(["受注", "active"]);

  await send(sales, orders.confirmSalesOrderAction, await targetOf("salesOrder", order.id));
  expect((await flowOf(order.id)).slice(0, 4)).toEqual([
    ["見積", "done"],
    ["受注", "done"],
    ["生産", "waiting"],
    ["出荷", "waiting"],
  ]);

  // 見積は受注のあとも残り、書き換えも、2 回目の受注もできない
  const ordered = (await getQuotation(id))!;
  expect(ordered.status).toBe("ORDERED");
  expect(ordered.salesOrders.map((row) => row.id)).toEqual([order.id]);
  await refused(sales, quotations.updateQuotationAction, { ...(await targetOf("quotation", id)), values: quotationInput() }, "編集できます");
  await refused(sales, quotations.removeQuotationAction, await targetOf("quotation", id), "削除できます");
  await refused(sales, orders.createSalesOrderAction, await orderInput(id), "受注にできるのは");
  expect((await auditOf(id)).join("\n")).toMatch(/登録しました[\s\S]*承認[\s\S]*提出[\s\S]*受注にしました/);
  expect(await auditOf(order.id)).toHaveLength(2);
  await expectConsistent();
});

it("同じ見積を 2 人が同時に受注にしても、受注は 1 件だけになる", async () => {
  const id = await submittedQuotation();
  const input = await orderInput(id);
  const { done, reasons } = await race(...[1, 2, 3].map(() => submit(sales, orders.createSalesOrderAction, input)));
  expect(done).toHaveLength(1);
  expect(reasons).toEqual(Array(2).fill("受注にできるのは、承認済または提出済の見積だけです。"));
  expect(await db.salesOrder.count({ where: { quotationId: id } })).toBe(1);

  // 受注を取り消すと、見積は提出済に戻り、改めて受注にできる
  await send(sales, orders.confirmSalesOrderAction, await targetOf("salesOrder", done[0]!.id));
  await send(sales, orders.cancelSalesOrderAction, { ...(await targetOf("salesOrder", done[0]!.id)), reason: "仕様の見直し" });
  expect((await getQuotation(id))!.status).toBe("SUBMITTED");
  const again = await send(sales, orders.createSalesOrderAction, input);
  expect(await db.salesOrder.findMany({ where: { quotationId: id }, orderBy: { number: "asc" }, select: { id: true, status: true } }))
    .toEqual([
      { id: done[0]!.id, status: "CANCELLED" },
      { id: again.id, status: "DRAFT" },
    ]);
  await expectConsistent();
});

it("数量と金額の誤り、ほかの得意先の見積、期限の切れた見積を断る", async () => {
  const base = quotationInput();
  const withLine = (values: object) => ({ ...base, lines: [{ ...base.lines[0]!, ...values }] });
  for (const [values, field] of [
    [{ quantity: "0" }, "lines.0.quantity"],
    [{ quantity: "-5" }, "lines.0.quantity"],
    [{ quantity: "1.5" }, "lines.0.quantity"],
    [{ unitPrice: "-100" }, "lines.0.unitPrice"],
    [{ unitPrice: "10.001" }, "lines.0.unitPrice"],
    [{ discountRate: "101" }, "lines.0.discountRate"],
  ] as const) {
    const result = await submit(sales, quotations.createQuotationAction, withLine(values));
    expect(result.ok ? "登録" : result.fieldErrors, JSON.stringify(values)).toHaveProperty([field]);
  }
  await refused(sales, quotations.createQuotationAction, { ...base, lines: [] }, "明細を1行以上", "lines");

  const id = await submittedQuotation();
  const other = await newCustomer();
  const input = await orderInput(id);
  await refused(sales, orders.createSalesOrderAction, { ...input, customerId: other.id }, "見積と同じ得意先", "customerId");
  const late = addCalendarDays(today, 31);
  const lines = input.lines.map((line) => ({ ...line, dueDate: addCalendarDays(late, 10) }));
  await refused(sales, orders.createSalesOrderAction, { ...input, orderDate: late, lines }, "有効期限", "orderDate");
  expect((await getQuotation(id))!.status).toBe("SUBMITTED");
  await expectConsistent();
});

it("与信限度額を超える受注は、承認されるまで確定しない", async () => {
  const limited = await newCustomer({ creditLimit: 200_000 });
  const confirm = async () => {
    const { id } = await send(sales, orders.createSalesOrderAction, await orderInput(await submittedQuotation(limited.id)));
    return id;
  };
  const [first, second] = [await confirm(), await confirm()];
  // 113,082 円の受注は 1 件だけ収まる。同時に確定しても、2 件とも確定することはない
  const { done } = await race(
    submit(sales, orders.confirmSalesOrderAction, await targetOf("salesOrder", first)),
    submit(sales, orders.confirmSalesOrderAction, await targetOf("salesOrder", second)),
  );
  expect(done).toHaveLength(2);
  expect(await db.salesOrder.count({ where: { customerId: limited.id, status: "CONFIRMED" } })).toBe(1);
  const waiting = await db.salesOrder.findFirstOrThrow({ where: { customerId: limited.id, status: "PENDING" } });
  await refused(sales, orders.approveSalesOrderAction, await targetOf("salesOrder", waiting.id), "権限がありません");
  await send(management, orders.approveSalesOrderAction, await targetOf("salesOrder", waiting.id));
  expect((await getSalesOrder(waiting.id))!.status).toBe("CONFIRMED");
  await expectConsistent();
});
