import { describe, expect, it } from "vitest";
import { quotationStatusOf } from "@/features/quotations/schema";
import { orderFlow } from "@/features/sales-orders/flow";
import { backlogAmountOf, outstandingOf, producedPercent } from "@/features/sales-orders/progress";
import { fromIsoDate } from "@/lib/format";

describe("見積の状態", () => {
  const statusOn = (status: "PENDING" | "APPROVED" | "SUBMITTED" | "ORDERED" | "LOST", today: string) =>
    quotationStatusOf({ status, validUntil: fromIsoDate("2026-12-07") }, today);

  it("有効期限の当日までは有効で、翌日から期限切れになる", () => {
    expect(statusOn("SUBMITTED", "2026-12-07")).toBe("SUBMITTED");
    expect(statusOn("SUBMITTED", "2026-12-08")).toBe("EXPIRED");
    expect(statusOn("APPROVED", "2026-12-08")).toBe("EXPIRED");
  });

  it("得意先の返事を待っていない見積は、期限切れにしない", () => {
    for (const status of ["PENDING", "ORDERED", "LOST"] as const) {
      expect(statusOn(status, "2027-12-08")).toBe(status);
    }
  });
});

describe("受注の進み具合", () => {
  const lineOf = (quantity: string, shippedQuantity: string) => ({
    quantity,
    shippedQuantity,
    unitPrice: "1000",
    discountRate: "10",
  });

  it("残りの数と金額は、確定した受注の未出荷の分だけを数える", () => {
    expect(outstandingOf(lineOf("10", "4"), "CONFIRMED").toString()).toBe("6");
    // 打ち切って完了にした受注と、取り消した受注には、残りがない
    expect(outstandingOf(lineOf("10", "4"), "COMPLETED").toString()).toBe("0");
    expect(outstandingOf(lineOf("10", "0"), "CANCELLED").toString()).toBe("0");
    const lines = [lineOf("10", "4"), lineOf("2", "2")];
    expect(backlogAmountOf({ status: "CONFIRMED", lines }).toString()).toBe("5400");
    expect(backlogAmountOf({ status: "DRAFT", lines }).toString()).toBe("0");
  });

  it("完成の割合は製造する明細だけで求め、作りすぎた分でほかの遅れを隠さない", () => {
    const line = (quantity: string, completed: string[], fromStock = false) => ({
      quantity,
      fromStock,
      productionOrders: completed.map((completedQuantity) => ({ completedQuantity })),
    });
    expect(producedPercent([line("10", ["3", "2"]), line("10", [], true)])).toBe(50);
    expect(producedPercent([line("10", ["30"]), line("10", [])])).toBe(50);
    expect(producedPercent([line("10", [], true)])).toBeNull();
  });
});

describe("見積から入金までの進み具合", () => {
  const line = { quantity: "10", shippedQuantity: "0", fromStock: false, productionOrders: [] };
  const order = (values: object = {}) =>
    ({ status: "CONFIRMED", quotation: null, closeReason: "", lines: [line], shipments: [], ...values }) as unknown as Parameters<
      typeof orderFlow
    >[0];
  const textOf = (...input: Parameters<typeof orderFlow>) =>
    orderFlow(...input).map((step) => `${step.label}:${step.state}:${step.note}`);

  it("見積のない受注と、在庫から出荷する受注では、その段階を飛ばす", () => {
    expect(textOf(order({ lines: [{ ...line, fromStock: true }] }), null)).toEqual([
      "見積:skipped:見積なし",
      "受注:done:確定済",
      "生産:skipped:在庫から出荷",
      "出荷:waiting:未出荷",
    ]);
  });

  it("検収を待つ出荷がある間は、すべて出荷しても、売上は終わらない", () => {
    const shipped = { status: "COMPLETED", lines: [{ ...line, shippedQuantity: "10", fromStock: true }] };
    const shipment = { recognition: "ACCEPTANCE", acceptedOn: null, cancelledAt: null };
    expect(textOf(order({ ...shipped, shipments: [shipment] }), []).slice(3)).toEqual([
      "出荷:done:すべて出荷",
      "売上:active:検収待ち 1件",
      "請求:waiting:未請求",
      "入金:waiting:未入金",
    ]);
  });

  it("一部だけ請求し、一部だけ入金した受注", () => {
    const billed = { invoices: [{ invoice: { paidAmount: "500", totalAmount: "1100" } }] };
    const shipped = { status: "COMPLETED", lines: [{ ...line, shippedQuantity: "10", fromStock: true }] };
    expect(textOf(order(shipped), [billed, { invoices: [] }]).slice(4)).toEqual([
      "売上:done:2件 計上",
      "請求:active:1 / 2件 請求",
      "入金:active:入金待ち",
    ]);
  });

  it("在庫と連動しない受注では、出荷の段階を示さず、完成したものをそのまま売上にする", () => {
    const simple = { linksInventory: false };
    expect(textOf(order(simple), [])).toEqual([
      "見積:skipped:見積なし",
      "受注:done:確定済",
      "製造:waiting:指示書なし",
      "売上:waiting:未計上",
      "請求:waiting:未請求",
      "入金:waiting:未入金",
    ]);
    const made = { ...line, productionOrders: [{ completedQuantity: "10" }] };
    expect(textOf(order({ ...simple, lines: [made] }), []).slice(2, 4)).toEqual(["製造:done:完成", "売上:waiting:未計上"]);
  });
});
