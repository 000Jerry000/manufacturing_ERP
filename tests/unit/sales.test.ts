import { describe, expect, it } from "vitest";
import { quotationStatusOf } from "@/features/quotations/schema";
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
