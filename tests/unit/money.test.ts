import { describe, expect, it } from "vitest";
import { lineAmount, marginOf, summarizeTax, sum } from "@/lib/money";

describe("lineAmount", () => {
  it("円未満を切り捨てる。小数の誤差は出さない", () => {
    expect(lineAmount("3", "333.35").toString()).toBe("1000");
    // number 型では 1.1 × 1000 が 1100.0000000000002 になる
    expect(lineAmount("1.1", "1000").toString()).toBe("1100");
    expect(lineAmount("0.1", "9.9").toString()).toBe("0");
  });

  it("赤伝の金額は、元の伝票と同じ大きさになる", () => {
    expect(lineAmount("-3", "333.35").toString()).toBe("-1000");
  });
});

describe("summarizeTax", () => {
  it("端数処理は明細ごとではなく、税率ごとに 1 回だけ行う", () => {
    const lines = [
      { amount: "105", taxRate: 10 },
      { amount: "105", taxRate: 10 },
      { amount: "105", taxRate: 10 },
    ];
    // 明細ごとに切り捨てると 30 円、合計してから切り捨てると 31 円
    const result = summarizeTax(lines, "FLOOR");
    expect(result.taxAmount.toString()).toBe("31");
    expect(result.totalAmount.toString()).toBe("346");
  });

  it("税率ごとに対象額と税額を分ける", () => {
    const result = summarizeTax(
      [
        { amount: "1000", taxRate: 0 },
        { amount: "1005", taxRate: 8 },
        { amount: "2005", taxRate: 10 },
      ],
      "ROUND",
    );
    expect(result.taxes.map((tax) => [tax.taxRate, tax.taxableAmount.toString(), tax.taxAmount.toString()])).toEqual([
      [10, "2005", "201"],
      [8, "1005", "80"],
      [0, "1000", "0"],
    ]);
    expect(result.subtotal.toString()).toBe("4010");
    expect(result.totalAmount.toString()).toBe("4291");
  });

  it("得意先ごとの端数処理に従い、マイナスでも大きさをそろえる", () => {
    const taxOf = (amount: string, rounding: "FLOOR" | "ROUND" | "CEIL") =>
      summarizeTax([{ amount, taxRate: 10 }], rounding).taxAmount.toString();
    expect([taxOf("15", "FLOOR"), taxOf("15", "ROUND"), taxOf("11", "CEIL")]).toEqual(["1", "2", "2"]);
    expect([taxOf("-15", "FLOOR"), taxOf("-15", "ROUND"), taxOf("-11", "CEIL")]).toEqual(["-1", "-2", "-2"]);
  });
});

it("sum は空でも 0 を返し、marginOf は売上 0 で率を出さない", () => {
  expect(sum([]).toString()).toBe("0");
  expect(sum(["0.1", "0.2"]).toString()).toBe("0.3");
  expect(marginOf("10000", "7333")).toMatchObject({ rate: "26.7%" });
  expect(marginOf("0", "100").rate).toBe("–");
});
