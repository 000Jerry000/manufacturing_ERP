import { afterAll, describe, expect, it } from "vitest";
import { cancelGoodsReceipt } from "@/features/goods-receipts/service";
import { getPositions } from "@/features/inventory/positions";
import { listExpectedLines } from "@/features/goods-receipts/queries";
import { expectedReceiptListSchema } from "@/features/goods-receipts/schema";
import { listPurchaseHistory } from "@/features/purchase-history/queries";
import { purchaseHistoryListSchema } from "@/features/purchase-history/schema";
import * as purchasing from "@/features/purchase-orders/service";
import { purchaseRequestSchema } from "@/features/purchase-requests/schema";
import * as requests from "@/features/purchase-requests/service";
import { purchaseReturnSchema } from "@/features/purchase-returns/schema";
import { cancelPurchaseReturn, createPurchaseReturn } from "@/features/purchase-returns/service";
import { getSuggestions } from "@/features/replenishment/queries";
import { purchasesByMonth, purchasesBySupplier } from "@/features/reports/queries";
import { evaluateSuppliers, evaluationStart } from "@/features/supplier-performance/queries";
import { EMPTY_LINE } from "@/lib/document-lines";
import { sum } from "@/lib/money";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import {
  approve,
  buyer,
  materialWarehouse,
  orderMaterial,
  planner,
  positionOf,
  purchaseTarget,
  receiptTarget,
  receive,
  secondWarehouse,
  today,
  warehouse,
} from "../support/flows";

afterAll(() => db.$disconnect());

const requestTarget = async (id: string) => {
  const { version } = await db.purchaseRequest.findUniqueOrThrow({ where: { id } });
  return { id, version };
};
const returnTarget = async (id: string) => {
  const { version } = await db.purchaseReturn.findUniqueOrThrow({ where: { id } });
  return { id, version };
};
const supplierByCode = (code: string) => db.supplier.findUniqueOrThrow({ where: { code } });

/** 材料は標準仕入先に、コードのない品物は工具の仕入先に依頼する */
async function newRequest(lines: { code?: string; quantity: string }[]) {
  const tools = await supplierByCode("S0010");
  const { id } = await requests.createPurchaseRequest(
    planner,
    purchaseRequestSchema.parse({
      requestDate: today,
      departmentId: "",
      purpose: "結合テスト",
      notes: "",
      lines: await Promise.all(
        lines.map(async ({ code, quantity }) => {
          const item = code ? await itemByCode(code) : null;
          const material = item && (await db.material.findUniqueOrThrow({ where: { itemId: item.id } }));
          return {
            ...EMPTY_LINE,
            itemId: item?.id ?? "",
            name: item ? "" : "ドリル",
            quantity,
            unit: item?.unit ?? "本",
            unitPrice: item ? "" : "1200",
            dueDate: addCalendarDays(today, 20),
            supplierId: material?.defaultSupplierId ?? tools.id,
          };
        }),
      ),
    }),
  );
  return id;
}

async function approvedRequest(lines: { code?: string; quantity: string }[]) {
  const id = await newRequest(lines);
  await requests.requestPurchaseRequestApproval(planner, await requestTarget(id));
  await requests.approvePurchaseRequest(buyer, await requestTarget(id));
  const rows = await db.purchaseRequestLine.findMany({
    where: { purchaseRequestId: id },
    orderBy: { lineNumber: "asc" },
  });
  return { id, lines: rows.map((row) => ({ id: row.id, supplierId: row.supplierId! })) };
}

/** 発注して受け入れた材料。返品の準備 */
async function receivedOrder(code: string, quantity: string, rejected = "0") {
  const item = await itemByCode(code);
  const order = await orderMaterial(item.id, quantity);
  await approve(order.id);
  const receipt = await receive(order.id, quantity, rejected);
  const [line] = await db.goodsReceiptLine.findMany({ where: { goodsReceiptId: receipt.id } });
  return { item, orderId: order.id, receiptId: receipt.id, lineId: line!.id };
}

const giveBack = async (
  received: { receiptId: string; lineId: string },
  quantity: string,
  handling: "REPLACE" | "REFUND",
  warehouseId = materialWarehouse.id,
) =>
  createPurchaseReturn(
    warehouse,
    purchaseReturnSchema.parse({
      goodsReceiptId: received.receiptId,
      receiptVersion: (await db.goodsReceipt.findUniqueOrThrow({ where: { id: received.receiptId } })).version,
      warehouseId,
      returnDate: today,
      reason: "材質の違い",
      handling,
      notes: "",
      lines: [{ goodsReceiptLineId: received.lineId, quantity }],
    }),
  );

describe("購買依頼", () => {
  it("承認した依頼を仕入先ごとに発注し、発注を取り消すと発注待ちに戻る", async () => {
    const material = await itemByCode("M00026");
    const before = await positionOf(material.id);
    const id = await newRequest([{ code: "M00026", quantity: "15" }, { quantity: "5" }]);
    expect((await positionOf(material.id)).requested.sub(before.requested).toString()).toBe("15");

    await requests.requestPurchaseRequestApproval(planner, await requestTarget(id));
    await requests.rejectPurchaseRequest(buyer, await requestTarget(id), "数量を確認してください");
    await requests.requestPurchaseRequestApproval(planner, await requestTarget(id));
    await requests.approvePurchaseRequest(buyer, await requestTarget(id));
    const lines = (
      await db.purchaseRequestLine.findMany({ where: { purchaseRequestId: id }, orderBy: { lineNumber: "asc" } })
    ).map((row) => ({ id: row.id, supplierId: row.supplierId! }));

    const orders = await purchasing.orderRequestLines(buyer, lines);
    expect(orders).toHaveLength(2);
    const ordered = await db.purchaseOrderLine.findMany({ where: { requestLineId: { in: lines.map((row) => row.id) } } });
    expect(ordered).toHaveLength(2);
    expect(ordered.find((row) => row.itemId === material.id)!.unitPrice.toString()).toBe("1980");

    // 依頼中から発注残に移り、見込みは変わらない
    const after = await positionOf(material.id);
    expect(after.requested.toString()).toBe(before.requested.toString());
    expect(after.onOrder.sub(before.onOrder).toString()).toBe("15");
    await expect(purchasing.orderRequestLines(buyer, lines)).rejects.toThrow();
    await expect(requests.cancelPurchaseRequest(planner, await requestTarget(id), "不要")).rejects.toThrow(
      "取り消せません",
    );

    const order = ordered.find((row) => row.itemId === material.id)!.purchaseOrderId;
    await purchasing.requestPurchaseOrderApproval(buyer, await purchaseTarget(order));
    await purchasing.cancelPurchaseOrder(buyer, await purchaseTarget(order), "仕入先を変える");
    expect((await positionOf(material.id)).requested.sub(before.requested).toString()).toBe("15");

    // 残りを打ち切ると、見込みからも外れる
    await requests.closePurchaseRequest(buyer, await requestTarget(id), "在庫で足りる");
    expect((await positionOf(material.id)).requested.toString()).toBe(before.requested.toString());
  });

  it("申請した本人は承認できず、承認するまで発注できない", async () => {
    const id = await newRequest([{ quantity: "1" }]);
    const [line] = await db.purchaseRequestLine.findMany({ where: { purchaseRequestId: id } });
    const input = [{ id: line!.id, supplierId: line!.supplierId! }];
    await requests.requestPurchaseRequestApproval(buyer, await requestTarget(id));
    await expect(requests.approvePurchaseRequest(buyer, await requestTarget(id))).rejects.toThrow("自分が申請したもの");
    await expect(purchasing.orderRequestLines(buyer, input)).rejects.toThrow("承認済ではありません");
    await requests.cancelPurchaseRequest(buyer, await requestTarget(id), "不要になった");
  });

  it("同じ依頼を同時に発注しても、発注は 1 件しかできない", async () => {
    const { lines } = await approvedRequest([{ quantity: "3" }]);
    const results = await Promise.allSettled([
      purchasing.orderRequestLines(buyer, lines),
      purchasing.orderRequestLines(buyer, lines),
    ]);
    expect(results.map((row) => row.status).toSorted()).toEqual(["fulfilled", "rejected"]);
    expect(await db.purchaseOrderLine.count({ where: { requestLineId: lines[0]!.id } })).toBe(1);
  });
});

describe("手配の提案", () => {
  it("見込みは在庫の画面と同じ数で、依頼すると提案から消える", async () => {
    const { item } = await receivedOrder("M00030", "5");
    await db.material.update({ where: { itemId: item.id }, data: { reorderPoint: "500" } });
    const positions = new Map((await getPositions(db, { type: "MATERIAL" })).map((row) => [row.itemId, row]));
    const suggestions = await getSuggestions(db, { today });
    expect(suggestions.map((row) => row.position.itemId).toSorted()).toEqual(
      [...positions.values()].filter((row) => row.needsReorder).map((row) => row.itemId).toSorted(),
    );
    for (const row of suggestions) {
      expect(row.projected.toString(), row.position.code).toBe(positions.get(row.position.itemId)!.projected.toString());
    }

    const target = suggestions.find((row) => row.position.itemId === item.id)!;
    expect(target.projected.add(target.quantity).gte(500)).toBe(true);
    const { id } = await requests.requestReorder(warehouse, [
      { itemId: item.id, quantity: target.quantity.toString() },
    ]);
    const request = await db.purchaseRequest.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    expect(request).toMatchObject({ source: "REORDER", status: "DRAFT" });
    expect(request.lines[0]!.supplierId).toBe((await supplierByCode("S0004")).id);
    expect(await getSuggestions(db, { today, itemIds: [item.id] })).toEqual([]);
    await requests.removePurchaseRequest(warehouse, await requestTarget(id));
    await db.material.update({ where: { itemId: item.id }, data: { reorderPoint: item.safetyStock } });
  });
});

describe("仕入先への返品", () => {
  it("代替品を受け取る返品は発注残に戻り、代替品を受け入れたあとは取り消せない", async () => {
    const received = await receivedOrder("M00010", "30", "5");
    const { item, orderId, receiptId } = received;
    // 受入時に 5kg を返したため、まだ 5kg の発注残がある
    await receive(orderId, "5");
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("COMPLETED");
    const before = await positionOf(item.id);

    await expect(giveBack(received, "26", "REPLACE")).rejects.toThrow("返品できる数(25kg)を超えています");
    await expect(giveBack(received, "10", "REPLACE", secondWarehouse.id)).rejects.toThrow("在庫が不足しています");
    const { id } = await giveBack(received, "10", "REPLACE");
    const after = await positionOf(item.id);
    expect(after.onHand.sub(before.onHand).toString()).toBe("-10");
    expect(after.onOrder.sub(before.onOrder).toString()).toBe("10");
    expect(after.projected.toString()).toBe(before.projected.toString());
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("ORDERED");
    const expected = await listExpectedLines(expectedReceiptListSchema.parse({ q: item.code }));
    expect(expected.rows.some((row) => row.purchaseOrderId === orderId)).toBe(true);
    const movement = await db.stockMovement.findFirstOrThrow({
      where: { purchaseReturnLine: { purchaseReturnId: id } },
    });
    expect([movement.type, movement.quantity.toString()]).toEqual(["PURCHASE_RETURN", "-10"]);

    // 返品が残っている入荷は取り消せない。返品を取り消すと、元に戻る
    await expect(cancelGoodsReceipt(warehouse, await receiptTarget(receiptId), "誤り")).rejects.toThrow("返品");
    await cancelPurchaseReturn(warehouse, await returnTarget(id), "返品しないことにした");
    expect((await positionOf(item.id)).onHand.toString()).toBe(before.onHand.toString());
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("COMPLETED");

    const second = await giveBack(received, "10", "REPLACE");
    await receive(orderId, "10");
    await expect(cancelPurchaseReturn(warehouse, await returnTarget(second.id), "誤り")).rejects.toThrow("代替品");
    expect((await positionOf(item.id)).onHand.toString()).toBe(before.onHand.toString());
  });

  it("代金を引いてもらう返品は発注残に戻さず、仕入高から引く", async () => {
    const month = today.slice(0, 7);
    const range = { from: month, to: month };
    const totals = async () => ({
      history: (
        await listPurchaseHistory(
          purchaseHistoryListSchema.parse({ from: `${month}-01`, to: today, size: "20" }),
        )
      ).amount,
      byMonth: sum((await purchasesByMonth(range)).map((row) => row.amount)),
      bySupplier: sum((await purchasesBySupplier(range)).map((row) => row.amount)),
    });
    const received = await receivedOrder("M00009", "40");
    const before = await totals();
    const { id } = await giveBack(received, "20", "REFUND");
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: received.orderId } })).status).toBe("COMPLETED");

    const after = await totals();
    expect(before.history.sub(after.history).toString()).toBe("4800");
    expect(after.byMonth.toString()).toBe(after.history.toString());
    expect(after.bySupplier.toString()).toBe(after.history.toString());

    const [entry] = (
      await listPurchaseHistory(
        purchaseHistoryListSchema.parse({ q: received.item.code, kind: "RETURN", sort: "date", dir: "desc" }),
      )
    ).rows;
    expect([entry!.document.href, entry!.quantity.toString(), entry!.amount.toString()]).toEqual([
      `/goods-receipts/returns/${id}`,
      "-20",
      "-4800",
    ]);
    await cancelPurchaseReturn(warehouse, await returnTarget(id), "誤り");
    expect((await totals()).history.toString()).toBe(before.history.toString());
  });

  it("同時に返品しても、受け入れた数より多くは返品できない", async () => {
    const received = await receivedOrder("M00017", "20");
    const results = await Promise.allSettled([
      giveBack(received, "15", "REFUND"),
      giveBack(received, "15", "REFUND"),
    ]);
    expect(results.map((row) => row.status).toSorted()).toEqual(["fulfilled", "rejected"]);
  });
});

describe("仕入先の評価", () => {
  it("不良の金額と、取引高が、入荷と返品から計算した額と一致する", async () => {
    const supplier = await supplierByCode("S0006");
    const load = async () => (await evaluateSuppliers(evaluationStart("3"), supplier.id))[0];
    const before = await load();
    const received = await receivedOrder("M00035", "40", "10");
    await giveBack(received, "10", "REFUND");
    const after = (await load())!;
    // 640 円 × 40 個のうち、受入時に 10 個、あとから 10 個を返した
    expect(after.delivered.sub(before?.delivered ?? 0).toString()).toBe("25600");
    expect(after.defective.sub(before?.defective ?? 0).toString()).toBe("12800");
    expect(after.amount.sub(before?.amount ?? 0).toString()).toBe("12800");
    expect(after.lines - (before?.lines ?? 0)).toBe(1);
    expect(after.onTime - (before?.onTime ?? 0)).toBe(1);
    expect(after.rating).not.toBe("A");
  });
});
