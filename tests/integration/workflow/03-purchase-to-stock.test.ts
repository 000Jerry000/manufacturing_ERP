import { afterAll, beforeEach, expect, it } from "vitest";
import { checkMaterials } from "@/features/production/availability";
import { purchaseOrderFormProps } from "@/features/purchase-orders/form-values";
import { getPurchaseOrder } from "@/features/purchase-orders/queries";
import { listRequestsOf } from "@/features/purchase-requests/queries";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { watchConsistency } from "../../support/consistency";
import {
  buyer,
  management,
  materialWarehouse,
  planTarget,
  planner,
  positionOf,
  releasedPlan,
  sales,
  today,
  warehouse,
} from "../../support/flows";
import { race, refused, send, signedIn, submit } from "../../support/send";
import { moveAll } from "../../support/shopfloor";
import { auditOf, targetOf } from "../../support/versions";
import { type Workshop, newWorkshop, stock } from "../../support/workshop";

/** シナリオ 3: 購買依頼から、発注、分割の入荷、材料の在庫まで */

const requests = await import("@/features/purchase-requests/actions");
const purchasing = await import("@/features/purchase-orders/actions");
const receipts = await import("@/features/goods-receipts/actions");
const { GET: purchasePdf } = await import("@/app/(app)/purchase-orders/[id]/pdf/route");

const expectConsistent = await watchConsistency();
afterAll(() => db.$disconnect());

let shop: Workshop;
let planId: string;
/** 丸棒 10 本の在庫に対して、丸棒 21 本とボルト 160 個を使う製造指示。丸棒 20 本とボルト 200 個を依頼する */
beforeEach(async () => {
  shop = await newWorkshop();
  await stock(shop.bar, "10");
  planId = await releasedPlan(shop.shaft, "40");
});

async function approvedRequest() {
  await send(planner, requests.requestShortagesAction, await planTarget(planId));
  const { id } = (await listRequestsOf(planId))[0]!;
  await send(planner, requests.requestPurchaseRequestApprovalAction, await targetOf("purchaseRequest", id));
  await send(buyer, requests.approvePurchaseRequestAction, await targetOf("purchaseRequest", id));
  const lines = await db.purchaseRequestLine.findMany({ where: { purchaseRequestId: id }, orderBy: { lineNumber: "asc" } });
  return { id, input: { lines: lines.map((line) => ({ id: line.id, supplierId: line.supplierId! })) } };
}

/** 発注済の、丸棒 20 本の発注。1 本 560 円 */
async function barOrder() {
  await send(buyer, purchasing.createPurchaseOrderAction, {
    type: "MATERIAL",
    supplierId: shop.barSupplier.id,
    orderDate: today,
    deliveryPlace: "",
    notes: "",
    internalNotes: "",
    lines: [
      {
        itemId: shop.bar, operationId: "", requestLineId: "", name: "", specification: "", quantity: "20", unit: "本",
        unitPrice: "560", taxRate: "10", dueDate: addCalendarDays(today, 7), notes: "",
      },
    ],
  });
  const { id } = await db.purchaseOrder.findFirstOrThrow({ where: { lines: { some: { itemId: shop.bar } } } });
  await send(buyer, purchasing.requestPurchaseOrderApprovalAction, await targetOf("purchaseOrder", id));
  await send(management, purchasing.approvePurchaseOrderAction, await targetOf("purchaseOrder", id));
  return id;
}

/** 画面を開いたときの内容に、届いた数と返品の数を入れたもの */
async function receiptInput(orderId: string, delivered: string, rejected = "0", values: object = {}) {
  const order = (await getPurchaseOrder(orderId))!;
  return {
    purchaseOrderId: orderId,
    orderVersion: order.version,
    warehouseId: materialWarehouse.id,
    receiptDate: today,
    deliveryNoteNumber: "",
    notes: "",
    lines: [
      {
        purchaseOrderLineId: order.lines[0]!.id,
        deliveredQuantity: delivered,
        rejectedQuantity: rejected,
        rejectReason: rejected === "0" ? "" : "曲がり",
      },
    ],
    ...values,
  };
}

const stateOf = async (orderId: string) => {
  const order = (await getPurchaseOrder(orderId))!;
  const { onHand } = await positionOf(shop.bar);
  return [order.status, String(order.lines[0]!.receivedQuantity), String(onHand)];
};

it("製造指示の不足を仕入先ごとに発注し、2 回に分けて入荷すると、在庫と平均単価、発注の状態が変わる", async () => {
  const request = await approvedRequest();
  // 発注できるのは購買だけ。依頼は、丸棒とボルトの仕入先ごとの発注書になる
  await refused(planner, purchasing.createPurchaseOrderAction, {} as never, "権限がありません");
  await send(buyer, requests.orderRequestLinesAction, request.input);
  const created = await db.purchaseOrder.findMany({
    where: { lines: { some: { requestLine: { purchaseRequestId: request.id } } } },
    include: { lines: true },
  });
  const summary = created.map((row) => [row.supplierId, row.lines.map((line) => [line.itemId, String(line.quantity)])]);
  expect(summary).toHaveLength(2);
  expect(summary).toEqual(
    expect.arrayContaining([
      [shop.barSupplier.id, [[shop.bar, "20"]]],
      [shop.boltSupplier.id, [[shop.bolt, "200"]]],
    ]),
  );
  await refused(buyer, requests.orderRequestLinesAction, request.input, "手配しています");

  // 交渉した単価に直して、承認を受ける。承認するまでは入荷できない
  const { id } = created.find((row) => row.supplierId === shop.barSupplier.id)!;
  const { defaultValues } = purchaseOrderFormProps((await getPurchaseOrder(id))!);
  const values = { ...defaultValues, lines: defaultValues.lines.map((line) => ({ ...line, unitPrice: "560" })) };
  await send(buyer, purchasing.updatePurchaseOrderAction, { ...(await targetOf("purchaseOrder", id)), values });
  await refused(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, "8"), "発注済の発注だけ");
  await send(buyer, purchasing.requestPurchaseOrderApprovalAction, await targetOf("purchaseOrder", id));
  await refused(buyer, purchasing.approvePurchaseOrderAction, await targetOf("purchaseOrder", id), "権限がありません");
  await send(management, purchasing.approvePurchaseOrderAction, await targetOf("purchaseOrder", id));
  const order = (await getPurchaseOrder(id))!;
  expect([order.subtotal, order.taxAmount, order.totalAmount].map(String)).toEqual(["11200", "1120", "12320"]);
  const pdf = await signedIn(buyer, () =>
    purchasePdf(new Request(`http://localhost/purchase-orders/${id}/pdf`), { params: Promise.resolve({ id }) }),
  );
  expect(pdf.status).toBe(200);
  expect(await stateOf(id)).toEqual(["ORDERED", "0", "10"]);

  // 8 本届く。残りの 12 本は、13 本のうち 1 本を曲がりのため返品して、受け入れる
  await send(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, "8"));
  expect(await stateOf(id)).toEqual(["ORDERED", "8", "18"]);
  await refused(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, "13"), "発注残(12本)を超えています");
  const last = await send(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, "13", "1"));
  expect(await stateOf(id)).toEqual(["COMPLETED", "20", "30"]);
  await refused(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, "1"), "発注済の発注だけ");

  // 入出庫の台帳: 準備の 10 本、8 本、12 本。平均単価は (10 × 500 + 20 × 560) ÷ 30 = 540 円
  const movements = await db.stockMovement.findMany({ where: { itemId: shop.bar }, orderBy: { id: "asc" } });
  expect(movements.map((row) => [row.type, String(row.quantity), String(row.amount), String(row.balanceAfter)])).toEqual([
    ["ADJUSTMENT", "10", "5000", "10"],
    ["RECEIPT", "8", "4480", "18"],
    ["RECEIPT", "12", "6720", "30"],
  ]);
  const position = await positionOf(shop.bar);
  expect([position.unitCost, position.onOrder].map(String)).toEqual(["540", "0"]);
  const [bars] = await checkMaterials(db, [{ itemId: shop.bar, requiredQuantity: "21" }], {
    startDate: today,
    own: [{ itemId: shop.bar, requiredQuantity: "21" }],
  });
  expect(bars).toMatchObject({ status: "STOCK", shortage: "0" });
  expect((await auditOf(last.id))[0]).toContain("入荷");
  await expectConsistent();
});

it("入荷を取り消すと、在庫と発注残が戻る。使ったあとは、在庫がマイナスになるため取り消せない", async () => {
  const id = await barOrder();
  const receipt = await send(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, "20"));
  const cancel = async () => ({ ...(await targetOf("goodsReceipt", receipt.id)), reason: "納品書の読み違い" });
  await stock(shop.bolt, "160");
  await moveAll(planId, "ISSUE");
  expect(await stateOf(id)).toEqual(["COMPLETED", "20", "9"]);
  await refused(warehouse, receipts.cancelGoodsReceiptAction, await cancel(), "在庫が不足しています");
  expect(await stateOf(id)).toEqual(["COMPLETED", "20", "9"]);

  await moveAll(planId, "RETURN");
  await send(warehouse, receipts.cancelGoodsReceiptAction, await cancel());
  expect(await stateOf(id)).toEqual(["ORDERED", "0", "10"]);
  await refused(warehouse, receipts.cancelGoodsReceiptAction, await cancel(), "既に取り消しています");
  // 取り消した入荷も、赤伝の入出庫も残る
  const movements = await db.stockMovement.findMany({ where: { goodsReceiptLine: { goodsReceiptId: receipt.id } }, orderBy: { id: "asc" } });
  expect(movements.map((row) => String(row.quantity))).toEqual(["20", "-20"]);
  expect(movements[1]!.reversesId).toBe(movements[0]!.id);
  await expectConsistent();
});

it("同じ納品を 2 人が同時に登録しても、1 回だけ入庫する", async () => {
  const id = await barOrder();
  // 分割の入荷なので、発注残だけでは二重の登録を見分けられない
  const input = await receiptInput(id, "8");
  const { done, reasons } = await race(...[1, 2, 3].map(() => submit(warehouse, receipts.createGoodsReceiptAction, input)));
  expect(done).toHaveLength(1);
  expect(reasons).toEqual(Array(2).fill(expect.stringContaining("ほかの利用者がこのデータを更新しました")));
  expect(await stateOf(id)).toEqual(["ORDERED", "8", "18"]);
  await expectConsistent();
});

it("同じ購買依頼を 2 人が同時に発注しても、発注は 1 回だけになる", async () => {
  const { id, input } = await approvedRequest();
  const { done } = await race(...[1, 2].map(() => submit(buyer, requests.orderRequestLinesAction, input)));
  expect(done).toHaveLength(1);
  expect(await db.purchaseOrderLine.count({ where: { requestLine: { purchaseRequestId: id } } })).toBe(2);
  await expectConsistent();
});

it("権限のない人、先の日付、数の誤りによる入荷を断り、在庫を変えない", async () => {
  const id = await barOrder();
  await refused(sales, receipts.createGoodsReceiptAction, await receiptInput(id, "8"), "権限がありません");
  const tomorrow = { receiptDate: addCalendarDays(today, 1) };
  await refused(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, "8", "0", tomorrow), "今日までの日付", "receiptDate");
  await refused(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, "8", "9"), "納品数以下", "lines.0.rejectedQuantity");
  for (const quantity of ["-8", "0", "0.5", "21"]) {
    const result = await submit(warehouse, receipts.createGoodsReceiptAction, await receiptInput(id, quantity));
    expect(result.ok, quantity).toBe(false);
  }
  expect(await stateOf(id)).toEqual(["ORDERED", "0", "10"]);
  expect(await db.goodsReceipt.count({ where: { purchaseOrderId: id } })).toBe(0);
  await expectConsistent();
});

it("部材の出庫が終わった製造指示は、ほかの製造指示で材料が足りなくなっても、購買を依頼しない", async () => {
  await stock(shop.bar, "11");
  await stock(shop.bolt, "160");
  await moveAll(planId, "ISSUE");
  const other = await releasedPlan(shop.shaft, "40");
  const materials = await checkMaterials(
    db,
    [shop.bar, shop.bolt].map((itemId) => ({ itemId, requiredQuantity: "0" })),
    { startDate: today },
  );
  expect(materials.map((row) => [row.status, row.shortage, row.arrival])).toEqual([
    ["STOCK", "0", null],
    ["STOCK", "0", null],
  ]);
  await refused(planner, requests.requestShortagesAction, await planTarget(planId), "足りない部材はありません");
  await send(planner, requests.requestShortagesAction, await planTarget(other));
  expect(await listRequestsOf(planId)).toHaveLength(0);
  expect(await listRequestsOf(other)).toHaveLength(1);
  await expectConsistent();
});
