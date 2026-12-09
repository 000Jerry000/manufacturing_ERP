import { describe, expect, it } from "vitest";
import { reserveLots } from "@/features/inventory/reservations";
import { splitValue } from "@/features/inventory/value";
import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { planReorder, recommendReorderPoint, roundUpToLot } from "@/features/replenishment/calc";
import { rateSupplier } from "@/features/supplier-performance/rating";
import { takeInOrder } from "@/lib/allocate";
import { sum, toDecimal } from "@/lib/money";
import { WorkCalendar } from "@/lib/work-calendar";

/** 2026-12-07 は月曜日 */
const today = "2026-12-07";
const calendar = new WorkCalendar(new Map());
const event = (date: string, quantity: string) => ({ date, quantity: toDecimal(quantity) });
const base = { onHand: "100", safetyStock: "20", reorderPoint: "40", orderLot: "10", leadTimeDays: 3, events: [] };

describe("手配の提案", () => {
  it("見込みが発注点を保てる間は、手配しない", () => {
    expect(planReorder(base, calendar, today)).toBeNull();
    expect(planReorder({ ...base, events: [event("2026-12-21", "-60")] }, calendar, today)).toBeNull();
  });

  it("発注点を下回っただけなら、今日発注し、発注単位に切り上げて発注点まで戻す", () => {
    const plan = planReorder({ ...base, events: [event("2026-12-21", "-65")] }, calendar, today)!;
    expect(plan).toMatchObject({ belowSafetyOn: null, stockoutOn: null, orderBy: today, urgency: "NOW" });
    expect(plan.projected.toString()).toBe("35");
    expect(plan.quantity.toString()).toBe("10");
    expect(plan.dueDate).toBe("2026-12-10");
  });

  it("使う日まで余裕があれば、安全在庫を保てる最後の発注日を示す", () => {
    const plan = planReorder({ ...base, events: [event("2026-12-21", "-90")] }, calendar, today)!;
    // 21 日(月)に下回るため、前の稼働日の 18 日(金)に届くように、その 3 稼働日前の 15 日までに発注する
    expect(plan).toMatchObject({
      belowSafetyOn: "2026-12-21",
      stockoutOn: null,
      orderBy: "2026-12-15",
      dueDate: "2026-12-18",
      urgency: "LATER",
    });
    expect(plan.quantity.toString()).toBe("30");
  });

  it("調達日数のうちに在庫がなくなるときは、欠品の見込みにする", () => {
    const plan = planReorder({ ...base, events: [event("2026-12-08", "-120")] }, calendar, today)!;
    expect(plan).toMatchObject({ stockoutOn: "2026-12-08", dueDate: "2026-12-10", urgency: "LATE" });
    expect(plan.orderBy < today).toBe(true);
  });

  it("発注残と依頼中の分は見込みに含め、予定日を過ぎたものは今日動くとみなす", () => {
    const events = [event("2026-12-01", "-90"), event("2026-12-07", "50"), event("2026-12-09", "20")];
    expect(planReorder({ ...base, events }, calendar, today)).toBeNull();
    const plan = planReorder({ ...base, events: events.slice(0, 1) }, calendar, today)!;
    expect(plan).toMatchObject({ belowSafetyOn: today, stockoutOn: null });
  });

  it("発注点の目安は、調達日数の間に使う数に安全在庫を足す", () => {
    const input = { used: "300", workingDays: 60, leadTimeDays: 3, safetyStock: "20" };
    expect(recommendReorderPoint(input).toString()).toBe("35");
    expect(recommendReorderPoint({ ...input, used: "0" }).toString()).toBe("20");
    expect(recommendReorderPoint({ ...input, workingDays: 0 }).toString()).toBe("20");
    expect(roundUpToLot(toDecimal("5.1"), "2.5").toString()).toBe("7.5");
  });
});

describe("ロット", () => {
  const text = (values: { toString(): string }[]) => values.map(String);

  it("並んだ順に割り振り、足りない分を返す", () => {
    const rows = [{ quantity: "3" }, { quantity: "0" }, { quantity: "5" }];
    const { parts, rest } = takeInOrder(rows, "6");
    expect(text(parts.map((part) => part.quantity))).toEqual(["3", "3"]);
    expect(rest.toString()).toBe("0");
    expect(takeInOrder(rows, "10").rest.toString()).toBe("2");
  });

  it("受注のために製造したロットは、その受注に引き当て、残りは古いロットから引き当てる", () => {
    const madeFor = { lineId: "a", remaining: "6" };
    const buckets = [
      { quantity: "10", madeFor: null },
      { quantity: "5", madeFor },
      { quantity: "5", madeFor },
    ];
    expect(text(reserveLots(buckets, "8"))).toEqual(["2", "5", "1"]);
    expect(text(reserveLots(buckets, "0"))).toEqual(["0", "0", "0"]);
    expect(sum(reserveLots(buckets, "100")).toString()).toBe("20");
  });

  it("ロットや倉庫に分けた金額を足すと、品目の在庫金額と一致する", () => {
    const rows = [{ quantity: "1" }, { quantity: "1" }, { quantity: "1" }];
    const unitCost = toDecimal("33.5");
    expect(sum(splitValue(rows, unitCost)).toString()).toBe(toDecimal("3").mul(unitCost).toDecimalPlaces(0).toString());
  });
});

describe("仕入先の評価", () => {
  const targets = { supplierOnTimeTarget: "95", supplierDefectLimit: "2" };
  const rate = (onTime: string | null, defects: string | null) =>
    rateSupplier({ onTimeRate: onTime ? toDecimal(onTime) : null, defectRate: defects ? toDecimal(defects) : null }, targets);

  it("納期と品質の目標を、いくつ達成したかで決める", () => {
    expect(rate("95", "2")).toBe("A");
    expect(rate("94.9", "0")).toBe("B");
    expect(rate("100", "2.1")).toBe("B");
    expect(rate("90", "5")).toBe("C");
    expect(rate("100", null)).toBe("A");
    expect(rate(null, null)).toBeNull();
  });
});

describe("単価の表示", () => {
  it("単価を見られない人は、金額の順に並べ替えられない", () => {
    expect(canViewMaterialCost(new Set(["purchaseOrders.view", "goodsReceipts.edit"]))).toBe(false);
    expect(withPriceSort({ sort: "amount", q: "" }, false, "number")).toEqual({ sort: "number", q: "" });
    expect(withPriceSort({ sort: "amount" }, true, "number")).toEqual({ sort: "amount" });
    expect(withPriceSort({ sort: "orderDate" }, false, "number")).toEqual({ sort: "orderDate" });
  });
});
