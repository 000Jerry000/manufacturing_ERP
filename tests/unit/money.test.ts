import { describe, expect, it } from "vitest";
import { discountLabel, discountTotal, lineAmount, marginOf, salesAmount, summarizeTax, sum } from "@/lib/money";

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

describe("値引率のある明細", () => {
  it("単価ではなく金額を値引し、円未満は最後に 1 回だけ切り捨てる", () => {
    expect(salesAmount("3", { unitPrice: "333.35", discountRate: "5" }).toString()).toBe("950");
    expect(salesAmount("1000", { unitPrice: "1.1", discountRate: "12.5" }).toString()).toBe("962");
    expect(salesAmount("-3", { unitPrice: "333.35", discountRate: "5" }).toString()).toBe("-950");
    expect(salesAmount("3", { unitPrice: "1000", discountRate: "100" }).toString()).toBe("0");
  });

  it("値引がなければ lineAmount と同じ金額になる", () => {
    expect(salesAmount("3", { unitPrice: "333.35", discountRate: "0" })).toEqual(lineAmount("3", "333.35"));
  });

  it("値引額の合計は、値引する前の金額との差になる", () => {
    const lineOf = (quantity: string, unitPrice: string, discountRate: string) => {
      const price = { unitPrice, discountRate };
      return { quantity, ...price, amount: salesAmount(quantity, price) };
    };
    expect(discountTotal([lineOf("3", "333.35", "5"), lineOf("2", "500", "0")]).toString()).toBe("50");
    expect(discountTotal([]).toString()).toBe("0");
    expect([discountLabel({ discountRate: "0" }), discountLabel({ discountRate: "12.50" })]).toEqual(["", "12.5%"]);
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
