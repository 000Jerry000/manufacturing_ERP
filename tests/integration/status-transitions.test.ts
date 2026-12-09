import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/action-result";
import { EMPTY_LINE } from "@/lib/document-lines";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { contextFor } from "../support/actors";
import { watchConsistency } from "../support/consistency";
import { materialWarehouse, newCustomer, productWarehouse, receive, shipmentInput, today } from "../support/flows";
import { type Person, send, submit } from "../support/send";
import { createInspection, moveAll, orderOf, record } from "../support/shopfloor";
import { type Workshop, newProduct, newWorkshop, stock } from "../support/workshop";

/**
 * 伝票の状態ごとに、すべての操作を試す。
 * 許す状態を表に書き、それ以外の状態では断って、伝票を変えないことを確かめる。
 * 自分の申請の承認を断る規則は別のテストで確かめるため、ここでは制限のないシステム管理者が操作する。
 */
const quotations = await import("@/features/quotations/actions");
const orders = await import("@/features/sales-orders/actions");
const requests = await import("@/features/purchase-requests/actions");
const purchases = await import("@/features/purchase-orders/actions");
const production = await import("@/features/production/actions");
const inspections = await import("@/features/inspections/actions");
const stocktakes = await import("@/features/stocktakes/actions");
const shipments = await import("@/features/shipments/actions");

// 組み合わせごとに伝票を作るため、標準の制限時間では足りない
vi.setConfig({ testTimeout: 180_000 });

const admin: Person = await contextFor("admin");
const expectConsistent = await watchConsistency();
afterAll(() => db.$disconnect());

type Target = { id: string; version: number };
type Table = "quotation" | "salesOrder" | "purchaseRequest" | "purchaseOrder" | "productionOrder" | "inspection" | "stocktake";
type Act = (target: Target) => Promise<ActionResult<unknown>>;

const REASON = "状態の試験";
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 入力の型は操作ごとに違い、入力の検証はサーバーで行う
const act = (action: any, extra: object = {}): Act => (target) => submit(admin, action, { ...target, ...extra } as never);

const load = (table: Table, id: string) =>
  (db[table] as typeof db.quotation).findUnique({ where: { id }, select: { id: true, version: true, status: true } });

async function targetOf(table: Table, id: string): Promise<Target> {
  const { version } = (await load(table, id))!;
  return { id, version };
}

/** 準備の操作。断られたら、その理由でテストを失敗させる */
async function step(table: Table, id: string, run: Act) {
  const result = await run(await targetOf(table, id));
  if (!result.ok) throw new Error(result.error);
}

type Builders = Record<string, () => Promise<string>>;
type Rules = Record<string, { run: Act; from: string[] }>;

/** すべての状態とすべての操作の組み合わせを、1 件ずつ新しい伝票で試し、許した状態の一覧を返す */
async function allowedStatuses(table: Table, builders: Builders, rules: Rules) {
  const found: Record<string, string[]> = {};
  for (const [name, { run }] of Object.entries(rules)) {
    found[name] = [];
    for (const [status, build] of Object.entries(builders)) {
      const id = await build();
      const before = await load(table, id);
      expect(before!.status, `${status} の準備`).toBe(status);
      const result = await run({ id, version: before!.version });
      if (result.ok) found[name].push(status);
      else {
        expect(result.error, `${status} の${name}`).not.toContain("処理中にエラーが発生しました");
        expect(result.error, `${status} の${name}`).not.toContain("入力内容を確認してください");
        expect(await load(table, id), `${status} の${name}を断ったあと`).toEqual(before);
      }
    }
  }
  return found;
}

const expectedOf = (rules: Rules) => Object.fromEntries(Object.entries(rules).map(([name, { from }]) => [name, from]));

let shop: Workshop;
let product: string;
let customerId: string;
beforeAll(async () => {
  shop = await newWorkshop();
  product = await newProduct("状態の試験の部品");
  customerId = (await newCustomer({ creditLimit: 1_000_000 })).id;
  await stock(product, "100000");
  await stock(shop.bar, "100000");
  await stock(shop.bolt, "100000");
});

const orderLine = (quantity = "10") => ({
  ...EMPTY_LINE,
  itemId: product,
  quantity,
  unit: "個" as const,
  unitPrice: "1000",
  dueDate: addCalendarDays(today, 30),
});

describe("見積", () => {
  const values = () => ({
    customerId,
    salesRepId: "",
    subject: REASON,
    inquiryDate: today,
    inquiryNotes: "",
    issueDate: today,
    validUntil: addCalendarDays(today, 30),
    deliveryTerms: "",
    deliveryPlace: "",
    paymentTerms: "",
    notes: "",
    internalNotes: "",
    lines: [orderLine()],
  });
  const draft = async () => (await send(admin, quotations.createQuotationAction, values())).id;
  const after = (from: () => Promise<string>, run: Act) => async () => {
    const id = await from();
    await step("quotation", id, run);
    return id;
  };
  const request = act(quotations.requestQuotationApprovalAction);
  const pending = after(draft, request);
  const approved = after(pending, act(quotations.approveQuotationAction));
  const submitted = after(approved, act(quotations.submitQuotationAction, { submittedOn: today }));
  const order = async (quotationId: string) =>
    submit(admin, orders.createSalesOrderAction, {
      customerId,
      quotationId,
      customerOrderNumber: "",
      salesRepId: "",
      subject: REASON,
      orderDate: today,
      deliveryPlace: "",
      notes: "",
      internalNotes: "",
      lines: [orderLine()],
    });

  it("許した状態でだけ、操作できる", async () => {
    const rules: Rules = {
      編集: { run: (target) => act(quotations.updateQuotationAction, { values: values() })(target), from: ["DRAFT", "REJECTED"] },
      削除: { run: act(quotations.removeQuotationAction), from: ["DRAFT", "REJECTED"] },
      申請: { run: request, from: ["DRAFT", "REJECTED"] },
      取り下げ: { run: act(quotations.withdrawQuotationAction), from: ["PENDING"] },
      承認: { run: act(quotations.approveQuotationAction), from: ["PENDING"] },
      差戻し: { run: act(quotations.rejectQuotationAction, { reason: REASON }), from: ["PENDING"] },
      提出: { run: act(quotations.submitQuotationAction, { submittedOn: today }), from: ["APPROVED"] },
      失注: { run: act(quotations.loseQuotationAction, { reason: REASON }), from: ["APPROVED", "SUBMITTED"] },
      作成中に戻す: { run: act(quotations.reopenQuotationAction), from: ["APPROVED", "SUBMITTED", "LOST"] },
      受注: { run: ({ id }) => order(id), from: ["APPROVED", "SUBMITTED"] },
    };
    const builders: Builders = {
      DRAFT: draft,
      PENDING: pending,
      REJECTED: after(pending, act(quotations.rejectQuotationAction, { reason: REASON })),
      APPROVED: approved,
      SUBMITTED: submitted,
      ORDERED: after(submitted, ({ id }) => order(id)),
      LOST: after(submitted, act(quotations.loseQuotationAction, { reason: REASON })),
    };
    expect(await allowedStatuses("quotation", builders, rules)).toEqual(expectedOf(rules));
    await expectConsistent();
  });
});

describe("受注", () => {
  const create = async (customer: string, quantity = "10") =>
    (
      await send(admin, orders.createSalesOrderAction, {
        customerId: customer,
        quotationId: "",
        customerOrderNumber: "",
        salesRepId: "",
        subject: REASON,
        orderDate: today,
        deliveryPlace: "",
        notes: "",
        internalNotes: "",
        lines: [orderLine(quantity)],
      })
    ).id;

  it("許した状態でだけ、操作できる", async () => {
    // 与信限度額を超える受注だけが承認待ちになるため、得意先を分ける
    const free = (await newCustomer()).id;
    const limited = (await newCustomer({ creditLimit: 1 })).id;
    const draft = () => create(free);
    const confirmed = async () => {
      const id = await draft();
      await step("salesOrder", id, act(orders.confirmSalesOrderAction));
      return id;
    };
    const ship = async (id: string, quantity: string) => {
      const lines = await db.salesOrderLine.findMany({ where: { salesOrderId: id } });
      return submit(admin, shipments.createShipmentAction, await shipmentInput({ orderId: id, lineIds: lines.map((row) => row.id) }, [quantity]));
    };
    const values = {
      customerId: free, quotationId: "", customerOrderNumber: "", salesRepId: "", subject: REASON, orderDate: today,
      deliveryPlace: "", notes: "", internalNotes: "", lines: [orderLine()],
    };
    const rules: Rules = {
      編集: { run: act(orders.updateSalesOrderAction, { values }), from: ["DRAFT"] },
      削除: { run: act(orders.removeSalesOrderAction), from: ["DRAFT"] },
      確定: { run: act(orders.confirmSalesOrderAction), from: ["DRAFT"] },
      取り下げ: { run: act(orders.withdrawSalesOrderAction), from: ["PENDING"] },
      承認: { run: act(orders.approveSalesOrderAction), from: ["PENDING"] },
      差戻し: { run: act(orders.rejectSalesOrderAction, { reason: REASON }), from: ["PENDING"] },
      未確定に戻す: { run: act(orders.reopenSalesOrderAction), from: ["CONFIRMED"] },
      取消: { run: act(orders.cancelSalesOrderAction, { reason: REASON }), from: ["DRAFT", "PENDING", "CONFIRMED"] },
      出荷: { run: ({ id }) => ship(id, "4"), from: ["CONFIRMED"] },
    };
    const builders: Builders = {
      DRAFT: draft,
      PENDING: async () => {
        const id = await create(limited);
        await step("salesOrder", id, act(orders.confirmSalesOrderAction));
        return id;
      },
      CONFIRMED: confirmed,
      COMPLETED: async () => {
        const id = await confirmed();
        const result = await ship(id, "10");
        if (!result.ok) throw new Error(result.error);
        return id;
      },
      CANCELLED: async () => {
        const id = await confirmed();
        await step("salesOrder", id, act(orders.cancelSalesOrderAction, { reason: REASON }));
        return id;
      },
    };
    expect(await allowedStatuses("salesOrder", builders, rules)).toEqual(expectedOf(rules));

    // 打ち切りは、一部を出荷した受注だけ。取消と未確定に戻す操作は、出荷したあとはできない
    const partial = await confirmed();
    expect((await ship(partial, "4")).ok).toBe(true);
    const before = await load("salesOrder", partial);
    for (const run of [act(orders.cancelSalesOrderAction, { reason: REASON }), act(orders.reopenSalesOrderAction)]) {
      expect((await run(await targetOf("salesOrder", partial))).ok).toBe(false);
    }
    expect(await load("salesOrder", partial)).toEqual(before);
    expect((await act(orders.closeSalesOrderAction, { reason: REASON })(await targetOf("salesOrder", await confirmed()))).ok).toBe(false);
    await step("salesOrder", partial, act(orders.closeSalesOrderAction, { reason: REASON }));
    expect((await load("salesOrder", partial))!.status).toBe("COMPLETED");
    await expectConsistent();
  });
});

describe("購買依頼と発注", () => {
  const line = () => ({
    ...EMPTY_LINE,
    itemId: shop.bar,
    quantity: "20",
    unit: "本" as const,
    unitPrice: "500",
    dueDate: addCalendarDays(today, 20),
  });
  const requestValues = () => ({
    requestDate: today,
    departmentId: "",
    purpose: REASON,
    notes: "",
    lines: [{ ...line(), supplierId: shop.barSupplier.id }],
  });
  const orderValues = () => ({
    type: "MATERIAL" as const,
    supplierId: shop.barSupplier.id,
    orderDate: today,
    deliveryPlace: "",
    notes: "",
    internalNotes: "",
    lines: [line()],
  });

  it("購買依頼は、許した状態でだけ操作できる", async () => {
    const draft = async () => (await send(admin, requests.createPurchaseRequestAction, requestValues())).id;
    const pending = async () => {
      const id = await draft();
      await step("purchaseRequest", id, act(requests.requestPurchaseRequestApprovalAction));
      return id;
    };
    const approved = async () => {
      const id = await pending();
      await step("purchaseRequest", id, act(requests.approvePurchaseRequestAction));
      return id;
    };
    const order = async (id: string) => {
      const row = await db.purchaseRequest.findUniqueOrThrow({ where: { id }, include: { lines: true } });
      return submit(admin, requests.orderRequestLinesAction, {
        lines: row.lines.map((item) => ({ id: item.id, supplierId: shop.barSupplier.id })),
      });
    };
    const rules: Rules = {
      編集: { run: (target) => act(requests.updatePurchaseRequestAction, { values: requestValues() })(target), from: ["DRAFT"] },
      削除: { run: act(requests.removePurchaseRequestAction), from: ["DRAFT"] },
      申請: { run: act(requests.requestPurchaseRequestApprovalAction), from: ["DRAFT"] },
      取り下げ: { run: act(requests.withdrawPurchaseRequestAction), from: ["PENDING"] },
      承認: { run: act(requests.approvePurchaseRequestAction), from: ["PENDING"] },
      差戻し: { run: act(requests.rejectPurchaseRequestAction, { reason: REASON }), from: ["PENDING"] },
      取消: { run: act(requests.cancelPurchaseRequestAction, { reason: REASON }), from: ["PENDING", "APPROVED"] },
      発注: { run: ({ id }) => order(id), from: ["APPROVED"] },
    };
    const builders: Builders = {
      DRAFT: draft,
      PENDING: pending,
      APPROVED: approved,
      CANCELLED: async () => {
        const id = await approved();
        await step("purchaseRequest", id, act(requests.cancelPurchaseRequestAction, { reason: REASON }));
        return id;
      },
    };
    expect(await allowedStatuses("purchaseRequest", builders, rules)).toEqual(expectedOf(rules));
    // 発注した依頼は、もう一度発注できず、取り消せない
    const ordered = await approved();
    expect((await order(ordered)).ok).toBe(true);
    expect((await order(ordered)).ok).toBe(false);
    const cancel = act(requests.cancelPurchaseRequestAction, { reason: REASON });
    expect((await cancel(await targetOf("purchaseRequest", ordered))).ok).toBe(false);
    await expectConsistent();
  });

  it("発注は、許した状態でだけ操作できる", async () => {
    const draft = async () => (await send(admin, purchases.createPurchaseOrderAction, orderValues())).id;
    const pending = async () => {
      const id = await draft();
      await step("purchaseOrder", id, act(purchases.requestPurchaseOrderApprovalAction));
      return id;
    };
    const ordered = async () => {
      const id = await pending();
      await step("purchaseOrder", id, act(purchases.approvePurchaseOrderAction));
      return id;
    };
    const receiveAll: Act = async ({ id }) => {
      try {
        await receive(id, "8");
        return { ok: true, data: null };
      } catch (error) {
        return { ok: false, error: (error as Error).message };
      }
    };
    const rules: Rules = {
      編集: { run: (target) => act(purchases.updatePurchaseOrderAction, { values: orderValues() })(target), from: ["DRAFT"] },
      削除: { run: act(purchases.removePurchaseOrderAction), from: ["DRAFT"] },
      申請: { run: act(purchases.requestPurchaseOrderApprovalAction), from: ["DRAFT"] },
      取り下げ: { run: act(purchases.withdrawPurchaseOrderAction), from: ["PENDING"] },
      承認: { run: act(purchases.approvePurchaseOrderAction), from: ["PENDING"] },
      差戻し: { run: act(purchases.rejectPurchaseOrderAction, { reason: REASON }), from: ["PENDING"] },
      取消: { run: act(purchases.cancelPurchaseOrderAction, { reason: REASON }), from: ["PENDING", "ORDERED"] },
      入荷: { run: receiveAll, from: ["ORDERED"] },
    };
    const builders: Builders = {
      DRAFT: draft,
      PENDING: pending,
      ORDERED: ordered,
      COMPLETED: async () => {
        const id = await ordered();
        await receive(id, "20");
        return id;
      },
      CANCELLED: async () => {
        const id = await ordered();
        await step("purchaseOrder", id, act(purchases.cancelPurchaseOrderAction, { reason: REASON }));
        return id;
      },
    };
    expect(await allowedStatuses("purchaseOrder", builders, rules)).toEqual(expectedOf(rules));
    // 一部を入荷した発注は取り消せず、残りを打ち切る
    const partial = await ordered();
    await receive(partial, "8");
    expect((await act(purchases.cancelPurchaseOrderAction, { reason: REASON })(await targetOf("purchaseOrder", partial))).ok).toBe(false);
    await step("purchaseOrder", partial, act(purchases.closePurchaseOrderAction, { reason: REASON }));
    expect((await load("purchaseOrder", partial))!.status).toBe("COMPLETED");
    await expectConsistent();
  });
});

describe("製造指示と検査", () => {
  const planValues = (quantity: string) => ({
    itemId: shop.shaft,
    salesOrderLineId: "",
    quantity,
    dueDate: addCalendarDays(today, 55),
    schedule: "BACKWARD" as const,
    baseDate: addCalendarDays(today, 55),
    priority: "NORMAL" as const,
    departmentId: "",
    managerId: "",
    notes: "",
  });
  const planned = async () => (await send(admin, production.createProductionOrderAction, planValues("2"))).id;
  const released = async () => {
    const id = await planned();
    await step("productionOrder", id, act(production.releaseProductionOrderAction));
    // 過去の日付の作業を登録できるように、早い日に発行したことにする
    await db.productionOrder.update({ where: { id }, data: { releasedAt: new Date(`${addCalendarDays(today, -40)}T00:00:00Z`) } });
    return id;
  };
  const issued = async () => {
    const id = await released();
    await moveAll(id, "ISSUE");
    return id;
  };
  const worked = async () => {
    const id = await issued();
    for (const operation of (await orderOf(id)).operations) await record(operation.id, { good: "2", complete: true, minutes: 5 });
    return id;
  };
  const inspect = async (id: string) =>
    (await createInspection({ type: "FINAL", targetId: id, quantity: "2", warehouseId: productWarehouse.id })).id;
  const approveInspection = async (id: string) => {
    await step("inspection", id, act(inspections.requestInspectionApprovalAction));
    await step("inspection", id, act(inspections.approveInspectionAction));
  };

  it("製造指示は、許した状態でだけ操作できる", async () => {
    const values = planValues("3");
    const rules: Rules = {
      計画の変更: { run: act(production.updateProductionOrderAction, { values }), from: ["PLANNED"] },
      発行: { run: act(production.releaseProductionOrderAction), from: ["PLANNED"] },
      計画に戻す: { run: act(production.unreleaseProductionOrderAction), from: ["RELEASED"] },
      取消: { run: act(production.cancelProductionOrderAction, { reason: REASON }), from: ["PLANNED", "RELEASED"] },
      中止: { run: act(production.abortProductionOrderAction, { reason: REASON }), from: ["IN_PROGRESS", "INSPECTION"] },
      最終検査: {
        run: async ({ id }) => {
          try {
            await inspect(id);
            return { ok: true, data: null };
          } catch (error) {
            return { ok: false, error: (error as Error).message };
          }
        },
        from: ["INSPECTION"],
      },
    };
    const builders: Builders = {
      PLANNED: planned,
      RELEASED: released,
      IN_PROGRESS: issued,
      INSPECTION: worked,
      COMPLETED: async () => {
        const id = await worked();
        await approveInspection(await inspect(id));
        return id;
      },
      CANCELLED: async () => {
        const id = await planned();
        await step("productionOrder", id, act(production.cancelProductionOrderAction, { reason: REASON }));
        return id;
      },
    };
    expect(await allowedStatuses("productionOrder", builders, rules)).toEqual(expectedOf(rules));
    await expectConsistent();
  });

  it("検査は、許した状態でだけ操作できる", async () => {
    const draft = async () => inspect(await worked());
    const pending = async () => {
      const id = await draft();
      await step("inspection", id, act(inspections.requestInspectionApprovalAction));
      return id;
    };
    const approved = async () => {
      const id = await draft();
      await approveInspection(id);
      return id;
    };
    const rules: Rules = {
      削除: { run: act(inspections.removeInspectionAction), from: ["DRAFT"] },
      申請: { run: act(inspections.requestInspectionApprovalAction), from: ["DRAFT"] },
      取り下げ: { run: act(inspections.withdrawInspectionAction), from: ["PENDING"] },
      承認: { run: act(inspections.approveInspectionAction), from: ["PENDING"] },
      差戻し: { run: act(inspections.rejectInspectionAction, { reason: REASON }), from: ["PENDING"] },
      取消: { run: act(inspections.cancelInspectionAction, { reason: REASON }), from: ["PENDING", "APPROVED"] },
    };
    const builders: Builders = {
      DRAFT: draft,
      PENDING: pending,
      APPROVED: approved,
      CANCELLED: async () => {
        const id = await approved();
        await step("inspection", id, act(inspections.cancelInspectionAction, { reason: REASON }));
        return id;
      },
    };
    expect(await allowedStatuses("inspection", builders, rules)).toEqual(expectedOf(rules));
    await expectConsistent();
  });
});

describe("棚卸", () => {
  it("許した状態でだけ、操作できる", async () => {
    // 同じ倉庫の棚卸は同時に進められないため、伝票ごとに倉庫を作る
    let serial = 0;
    const counting = async () => {
      serial += 1;
      const base = await db.warehouse.findUniqueOrThrow({ where: { id: materialWarehouse.id } });
      const room = await db.warehouse.create({ data: { ...base, id: undefined, defaultItemType: null, code: `TQ${serial}`, name: `状態の試験${serial}` } });
      const { id } = await send(admin, stocktakes.createStocktakeAction, { warehouseId: room.id, countDate: today, notes: "" });
      await step("stocktake", id, act(stocktakes.addStocktakeItemAction, { itemId: shop.bar }));
      const row = await db.stocktake.findUniqueOrThrow({ where: { id }, include: { lines: true } });
      await step(
        "stocktake",
        id,
        act(stocktakes.saveStocktakeCountsAction, { lines: row.lines.map((line) => ({ id: line.id, countedQuantity: "1", reason: REASON })) }),
      );
      return id;
    };
    const pending = async () => {
      const id = await counting();
      await step("stocktake", id, act(stocktakes.requestStocktakeApprovalAction));
      return id;
    };
    const rules: Rules = {
      品目の追加: { run: act(stocktakes.addStocktakeItemAction, { itemId: shop.bolt }), from: ["COUNTING"] },
      申請: { run: act(stocktakes.requestStocktakeApprovalAction), from: ["COUNTING"] },
      取り下げ: { run: act(stocktakes.withdrawStocktakeAction), from: ["PENDING"] },
      承認: { run: act(stocktakes.approveStocktakeAction), from: ["PENDING"] },
      差戻し: { run: act(stocktakes.rejectStocktakeAction, { reason: REASON }), from: ["PENDING"] },
      取消: { run: act(stocktakes.cancelStocktakeAction, { reason: REASON }), from: ["COUNTING", "PENDING"] },
    };
    const builders: Builders = {
      COUNTING: counting,
      PENDING: pending,
      APPROVED: async () => {
        const id = await pending();
        await step("stocktake", id, act(stocktakes.approveStocktakeAction));
        return id;
      },
      CANCELLED: async () => {
        const id = await counting();
        await step("stocktake", id, act(stocktakes.cancelStocktakeAction, { reason: REASON }));
        return id;
      },
    };
    expect(await allowedStatuses("stocktake", builders, rules)).toEqual(expectedOf(rules));
    await expectConsistent();
  });
});
