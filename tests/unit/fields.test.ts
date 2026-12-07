import { describe, expect, it } from "vitest";
import { standardMaterialCost } from "@/features/products/bom";
import { bomSchema } from "@/features/products/schema";
import { Prisma } from "@/generated/prisma/client";
import {
  decimal,
  integer,
  kanaText,
  masterCode,
  optionalDecimal,
  optionalId,
  optionalRegistrationNumber,
  positiveDecimal,
  requiredPhone,
} from "@/lib/fields";
import { formatDate, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { formatPaymentTerms, isPaymentAfterClosing } from "@/lib/payment-terms";
import { toKatakana } from "@/lib/search-text";

describe("数値の入力", () => {
  const price = decimal({ label: "単価", integerDigits: 12, scale: 2 });

  it.each([
    ["1,200", "1200"],
    ["1,234.50", "1234.5"],
    ["007", "7"],
    ["0.00", "0"],
    ["123456789012.99", "123456789012.99"],
  ])("%s を誤差なく %s として扱う", (input, expected) => {
    expect(price.parse(input)).toBe(expected);
  });

  it.each(["", "-1", "1.234", "1e5", "abc", "1234567890123", "."])("「%s」は受け付けない", (input) => {
    expect(price.safeParse(input).success).toBe(false);
  });

  it("0 を許さない項目と、空欄を許す項目を区別する", () => {
    const options = { label: "数量", integerDigits: 5, scale: 3 };
    expect(positiveDecimal(options).safeParse("0.000").success).toBe(false);
    expect(positiveDecimal(options).parse("0.001")).toBe("0.001");
    expect(optionalDecimal(options).parse("")).toBeNull();
  });

  it("日数は上限までの整数に限る", () => {
    expect(integer("日数", 365).parse("14")).toBe(14);
    expect(integer("日数", 365).safeParse("366").success).toBe(false);
    expect(integer("日数", 365).safeParse("1.5").success).toBe(false);
  });
});

describe("文字の入力", () => {
  it("全角や小文字のコードを半角大文字にそろえる", () => {
    expect(masterCode(20).parse(" ab-01 ")).toBe("AB-01");
    expect(masterCode(20).parse("")).toBe("");
    expect(masterCode(20).safeParse("部品1").success).toBe(false);
  });

  it("半角カナのフリガナを全角にし、漢字は受け付けない", () => {
    expect(kanaText("フリガナ").parse("ヤマダ タロウ")).toBe("ヤマダ タロウ");
    expect(kanaText("フリガナ").safeParse("山田").success).toBe(false);
  });

  it("電話番号と登録番号の形式を確認する", () => {
    expect(requiredPhone.parse("052-000-1234")).toBe("052-000-1234");
    expect(requiredPhone.safeParse("").success).toBe(false);
    expect(optionalRegistrationNumber.parse("t0000000000001")).toBe("T0000000000001");
    expect(optionalRegistrationNumber.parse("")).toBeNull();
    expect(optionalRegistrationNumber.safeParse("T123").success).toBe(false);
  });

  it("未選択の参照先は null にする", () => {
    expect(optionalId.parse("")).toBeNull();
    expect(optionalId.safeParse("1").success).toBe(false);
  });

  it("ひらがなと半角カナで、フリガナを検索できる", () => {
    expect(toKatakana("ひなせ")).toBe("ヒナセ");
    expect(toKatakana("ヒナセ")).toBe("ヒナセ");
  });
});

describe("支払条件", () => {
  const terms = (closingDay: number, paymentMonthOffset: number, paymentDay: number) => ({
    closingDay,
    paymentMonthOffset,
    paymentDay,
  });

  it("末日を含めて日本語で表示する", () => {
    expect(formatPaymentTerms(terms(20, 1, 31))).toBe("20日締め 翌月末日払い");
    expect(formatPaymentTerms(terms(31, 2, 10))).toBe("末日締め 翌々月10日払い");
  });

  it("締日より前の当月払いは認めない", () => {
    expect(isPaymentAfterClosing(terms(20, 0, 31))).toBe(true);
    expect(isPaymentAfterClosing(terms(20, 0, 20))).toBe(false);
    expect(isPaymentAfterClosing(terms(31, 1, 5))).toBe(true);
  });
});

describe("日付と数値の表示", () => {
  it("日付だけの値は、時差で前後の日にずれない", () => {
    const date = fromIsoDate("2026-01-01");
    expect(toIsoDate(date)).toBe("2026-01-01");
    expect(formatDate(date)).toBe("2026/01/01");
  });

  it("桁数の大きい数値も丸めずに区切る", () => {
    expect(formatDecimal(new Prisma.Decimal("123456789012.99"))).toBe("123,456,789,012.99");
  });
});

describe("部品構成", () => {
  const line = (quantity: string, lossRate: string, standardCost: string) => ({
    quantity: new Prisma.Decimal(quantity),
    lossRate: new Prisma.Decimal(lossRate),
    component: { standardCost: new Prisma.Decimal(standardCost) },
  });

  it("ロス率を見込んだ部材費を、誤差なく合計する", () => {
    // 0.1 × 1.05 × 620 = 65.1、3 × 18 = 54
    expect(standardMaterialCost([line("0.1", "5", "620"), line("3", "0", "18")]).toString()).toBe("119.1");
    // 0.185 × 1.03 × 980 = 186.739
    expect(standardMaterialCost([line("0.185", "3", "980")]).toString()).toBe("186.74");
    expect(standardMaterialCost([]).toString()).toBe("0");
  });

  it("同じ部材を 2 行に分けて登録できない", () => {
    const componentItemId = "01a24ee0-188c-7767-a2d3-9c26cb548e25";
    const row = { componentItemId, quantity: "1", lossRate: "0", notes: "" };
    const result = bomSchema.safeParse({ effectiveFrom: "2026-04-01", notes: "", lines: [row, row] });
    expect(result.error?.issues[0]?.path).toEqual(["lines", 1, "componentItemId"]);
  });
});
