import { afterAll, describe, expect, it } from "vitest";
import { toLineValues } from "@/features/lookup/line-values";
import { getCreditStatus } from "@/features/sales-orders/credit";
import { salesOrderSchema } from "@/features/sales-orders/schema";
import * as orders from "@/features/sales-orders/service";
import { listQuotations } from "@/features/quotations/queries";
import { quotationListSchema, quotationSchema } from "@/features/quotations/schema";
import * as quotations from "@/features/quotations/service";
import { businessToday } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";
import { contextFor, customerByCode, itemByCode } from "../support/actors";

afterAll(() => db.$disconnect());

const sales = await contextFor("sales");
const management = await contextFor("management");
const admin = await contextFor("admin");
const customer = await customerByCode("C0002");
const other = await customerByCode("C0001");
const product = await itemByCode("P00001");
const today = businessToday();

const line = (overrides: Record<string, string> = {}) => ({
  itemId: product.id,
  name: "",
  specification: "AT-001",
  quantity: "10",
  unit: "個" as const,
  unitPrice: "1,250.5",
  discountRate: "",
  taxRate: "10",
  dueDate: "",
  notes: "",
  ...overrides,
});

const newQuotation = (lines = [line()], dates: { issueDate?: string; validUntil?: string } = {}) =>
  quotations.createQuotation(
    sales,
    quotationSchema.parse({
      customerId: customer.id,
      salesRepId: "",
      subject: "試験部品の見積",
      inquiryDate: "",
      inquiryNotes: "",
      issueDate: "2031-04-10",
      validUntil: "2031-05-10",
      deliveryTerms: "",
      deliveryPlace: "",
      paymentTerms: "",
      notes: "",
      internalNotes: "",
      lines,
      ...dates,
    }),
  );

const orderInput = (overrides: Record<string, unknown> = {}) =>
  salesOrderSchema.parse({
    customerId: customer.id,
    quotationId: "",
    customerOrderNumber: "PO-1",
    salesRepId: "",
    subject: "試験部品の受注",
    orderDate: "2031-04-20",
    deliveryPlace: "",
    notes: "",
    internalNotes: "",
    lines: [line({ dueDate: "2031-05-20" })],
    ...overrides,
  });

const quotationOf = (id: string) => db.quotation.findUniqueOrThrow({ where: { id } });
const orderOf = (id: string) => db.salesOrder.findUniqueOrThrow({ where: { id } });
const target = async (find: (id: string) => Promise<{ version: number }>, id: string) => ({
  id,
  version: (await find(id)).version,
});
const quotationTarget = (id: string) => target(quotationOf, id);
const orderTarget = (id: string) => target(orderOf, id);

async function approvedQuotation() {
  const { id } = await newQuotation();
  await quotations.requestQuotationApproval(sales, await quotationTarget(id));
  await quotations.approveQuotation(management, await quotationTarget(id));
  return id;
}

describe("見積", () => {
  it("月ごとの連番を付け、製品名・標準原価・税額を伝票に残す", async () => {
    const first = await newQuotation();
    const second = await newQuotation([
      line(),
      line({ itemId: "", name: "新規ブラケット", quantity: "3", unitPrice: "333.35" }),
    ]);
    expect(first.number).toMatch(/^Q3104-\d{4}$/);
    expect(Number(second.number.slice(-4))).toBe(Number(first.number.slice(-4)) + 1);

    const row = await db.quotation.findUniqueOrThrow({
      where: { id: second.id },
      include: { lines: { orderBy: { lineNumber: "asc" } } },
    });
    expect(row.lines[0]).toMatchObject({ name: product.name, itemId: product.id });
    expect(row.lines[0]!.standardCost?.toString()).toBe(product.standardCost.toString());
    expect(row.lines[1]).toMatchObject({ name: "新規ブラケット", itemId: null, standardCost: null });
    // 12,505 + 1,000 = 13,505 円、消費税は切り捨て
    expect([row.subtotal, row.taxAmount, row.totalAmount].map(String)).toEqual(["13505", "1350", "14855"]);
  });

  it("申請した本人は承認できず、承認されると申請者に通知する", async () => {
    const { id } = await newQuotation();
    await quotations.requestQuotationApproval(sales, await quotationTarget(id));
    const href = `/quotations/${id}`;
    expect(await db.notification.count({ where: { href, userId: management.actor.id } })).toBe(1);
    await expect(
      quotations.approveQuotation(
        { ...sales, actor: { ...sales.actor, permissions: management.actor.permissions } },
        await quotationTarget(id),
      ),
    ).rejects.toThrow("自分が申請したものは承認できません");
    await quotations.approveQuotation(management, await quotationTarget(id));
    expect(await quotationOf(id)).toMatchObject({ status: "APPROVED", approvedById: management.actor.id });
    expect(await db.notification.count({ where: { href, userId: sales.actor.id } })).toBe(1);
  });

  it("作成中のときだけ編集でき、古い画面からの操作は受け付けない", async () => {
    const { id } = await newQuotation();
    const stale = await quotationTarget(id);
    await quotations.requestQuotationApproval(sales, stale);
    await expect(quotations.withdrawQuotation(sales, stale)).rejects.toThrow("ほかの利用者が");
    await expect(quotations.removeQuotation(sales, await quotationTarget(id))).rejects.toThrow(
      "作成中か差戻しの見積だけ削除できます",
    );
    await quotations.rejectQuotation(management, await quotationTarget(id), "単価を見直してください");
    expect(await quotationOf(id)).toMatchObject({ status: "REJECTED", rejectionReason: "単価を見直してください" });
    // 差し戻された見積は、直してもう一度申請できる
    await quotations.requestQuotationApproval(sales, await quotationTarget(id));
    expect(await quotationOf(id)).toMatchObject({ status: "PENDING", rejectionReason: "" });
    await quotations.rejectQuotation(management, await quotationTarget(id), "もう一度見直してください");
    await quotations.removeQuotation(sales, await quotationTarget(id));
    expect(await db.quotation.findUnique({ where: { id } })).toBeNull();
  });

  it("明細ごとの値引率で金額を計算し、受注にも引き継ぐ", async () => {
    const { id } = await newQuotation([line({ discountRate: "5" }), line({ quantity: "3", unitPrice: "333.35" })]);
    const row = await db.quotation.findUniqueOrThrow({
      where: { id },
      include: { lines: { orderBy: { lineNumber: "asc" } } },
    });
    // 12,505 円の 5% 引きは 11,879.75 円。円未満を切り捨てる
    expect(row.lines.map((item) => [String(item.discountRate), String(item.amount)])).toEqual([
      ["5", "11879"],
      ["0", "1000"],
    ]);
    expect([row.subtotal, row.taxAmount, row.totalAmount].map(String)).toEqual(["12879", "1287", "14166"]);

    const { id: copyId } = await quotations.duplicateQuotation(sales, id);
    const copied = await db.quotationLine.findMany({ where: { quotationId: copyId }, orderBy: { lineNumber: "asc" } });
    expect(copied.map((item) => String(item.discountRate))).toEqual(["5", "0"]);
    // 受注の登録画面には、見積の値引率を入れておく
    const { id: orderId } = await orders.createSalesOrder(
      sales,
      orderInput({ lines: row.lines.map((item) => ({ ...toLineValues(item), dueDate: "2031-05-20" })) }),
    );
    expect(await orderOf(orderId)).toMatchObject({ subtotal: row.subtotal, totalAmount: row.totalAmount });

    for (const discountRate of ["100.1", "-1", "5.555"]) {
      expect(() => newQuotation([line({ discountRate })])).toThrow();
    }
  });

  it("有効期限を過ぎた見積は、申請も承認も提出も受注もできない", async () => {
    const past = { issueDate: addCalendarDays(today, -30), validUntil: addCalendarDays(today, -1) };
    const { id } = await newQuotation([line()], past);
    await expect(quotations.requestQuotationApproval(sales, await quotationTarget(id))).rejects.toThrow("有効期限");

    // 申請したあと、承認を待っている間に期限が過ぎた
    const yesterday = { now: new Date(`${past.validUntil}T10:00:00+09:00`) };
    await quotations.requestQuotationApproval({ ...sales, ...yesterday }, await quotationTarget(id));
    await expect(quotations.approveQuotation(management, await quotationTarget(id))).rejects.toThrow("有効期限");
    await quotations.approveQuotation({ ...management, ...yesterday }, await quotationTarget(id));
    await expect(quotations.submitQuotation(sales, await quotationTarget(id), today)).rejects.toThrow("有効期限");
    await quotations.submitQuotation(sales, await quotationTarget(id), past.validUntil);

    const list = async (status: string) =>
      (await listQuotations(quotationListSchema.parse({ status, size: "100" }))).rows.map((row) => row.id);
    expect(await list("EXPIRED")).toContain(id);
    expect(await list("SUBMITTED")).not.toContain(id);
    expect(await list("OPEN")).not.toContain(id);

    const order = (orderDate: string) =>
      orders.createSalesOrder(sales, orderInput({ quotationId: id, orderDate, lines: [line({ dueDate: "2031-05-20" })] }));
    await expect(order(today)).rejects.toMatchObject({ fieldErrors: { orderDate: expect.stringContaining("有効期限") } });
    // 期限までに受けた注文を、あとから登録する場合は受け付ける
    await order(past.validUntil);
    expect((await quotationOf(id)).status).toBe("ORDERED");
  });

  it("ほかの得意先の専用品は選べない", async () => {
    const exclusive = await db.product.findFirstOrThrow({ where: { customerId: other.id } });
    await expect(newQuotation([line({ itemId: exclusive.itemId })])).rejects.toMatchObject({
      fieldErrors: { "lines.0.itemId": "ほかの得意先の専用品は選択できません" },
    });
  });
});

describe("受注", () => {
  it("見積から受注すると見積が受注になり、取り消すと提出済に戻る", async () => {
    const quotationId = await approvedQuotation();
    await expect(
      orders.createSalesOrder(sales, orderInput({ quotationId, customerId: other.id })),
    ).rejects.toThrow("見積と同じ得意先");
    const { id, number } = await orders.createSalesOrder(sales, orderInput({ quotationId }));
    expect(number).toMatch(/^SO3104-\d{4}$/);
    expect((await quotationOf(quotationId)).status).toBe("ORDERED");
    await expect(orders.createSalesOrder(sales, orderInput({ quotationId }))).rejects.toThrow(
      "承認済または提出済の見積だけ",
    );

    await orders.confirmSalesOrder(admin, await orderTarget(id));
    expect((await orderOf(id)).status).toBe("CONFIRMED");
    await orders.cancelSalesOrder(sales, await orderTarget(id), "得意先の都合");
    expect(await orderOf(id)).toMatchObject({ status: "CANCELLED", cancelReason: "得意先の都合" });
    expect((await quotationOf(quotationId)).status).toBe("SUBMITTED");
  });

  it("未確定の受注を削除したときも、見積を元に戻す", async () => {
    const quotationId = await approvedQuotation();
    const { id } = await orders.createSalesOrder(sales, orderInput({ quotationId }));
    await orders.removeSalesOrder(sales, await orderTarget(id));
    expect((await quotationOf(quotationId)).status).toBe("SUBMITTED");
  });

  it("与信限度額を超えると承認待ちになり、限度内なら確定する", async () => {
    const limited = await db.customer.create({
      data: { ...(await customerByCode("C0003")), id: undefined, code: "CREDIT-1", creditLimit: "20000" },
    });
    const create = async () => {
      const { id } = await orders.createSalesOrder(sales, orderInput({ customerId: limited.id }));
      return id;
    };
    // 1 件 13,755 円(税込)。2 件目で限度額 20,000 円を超える
    const first = await create();
    const second = await create();
    expect(await orders.confirmSalesOrder(sales, await orderTarget(first))).toEqual({ status: "CONFIRMED" });
    expect(String((await getCreditStatus(db, limited.id)).used)).toBe("13755");
    expect(await orders.confirmSalesOrder(sales, await orderTarget(second))).toEqual({ status: "PENDING" });

    await orders.rejectSalesOrder(management, await orderTarget(second), "入金を待つ");
    await orders.confirmSalesOrder(sales, await orderTarget(second));
    await orders.approveSalesOrder(management, await orderTarget(second));
    expect(await orderOf(second)).toMatchObject({ status: "CONFIRMED", approvedById: management.actor.id });
    expect(String((await getCreditStatus(db, limited.id)).used)).toBe("27510");
  });

  it("同時に確定しても、与信限度額を超えて確定しない", async () => {
    const limited = await db.customer.create({
      data: { ...(await customerByCode("C0003")), id: undefined, code: "CREDIT-2", creditLimit: "20000" },
    });
    const ids = await Promise.all(
      [1, 2, 3].map(() => orders.createSalesOrder(sales, orderInput({ customerId: limited.id }))),
    );
    const results = await Promise.all(
      ids.map(async ({ id }) => orders.confirmSalesOrder(sales, await orderTarget(id))),
    );
    expect(results.map((result) => result.status).toSorted()).toEqual(["CONFIRMED", "PENDING", "PENDING"]);
  });

  it("確定を取り消すと編集でき、納期は受注日より前にできない", async () => {
    const { id } = await orders.createSalesOrder(SYSTEM_CONTEXT, orderInput());
    await orders.confirmSalesOrder(admin, await orderTarget(id));
    await expect(orders.updateSalesOrder(sales, await orderTarget(id), orderInput())).rejects.toThrow(
      "未確定の受注だけ編集できます",
    );
    await orders.reopenSalesOrder(sales, await orderTarget(id));
    await orders.updateSalesOrder(
      sales,
      await orderTarget(id),
      orderInput({
        lines: [line({ dueDate: "2031-05-20", quantity: "6" }), line({ dueDate: "2031-06-20", quantity: "4" })],
      }),
    );
    const log = await db.auditLog.findFirstOrThrow({
      where: { entityId: id, action: "UPDATE" },
      orderBy: { occurredAt: "desc" },
    });
    expect(Object.keys(log.changes as object)).toEqual(["明細1", "明細2"]);
    expect(() => orderInput({ lines: [line({ dueDate: "2031-04-01" })] })).toThrow("受注日以降");
  });
});
