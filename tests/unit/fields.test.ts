import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { calendarDaySchema } from "@/features/calendar/schema";
import { goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { inspectionSchema } from "@/features/inspections/schema";
import { createMaterialSchema } from "@/features/materials/schema";
import { paymentSchema } from "@/features/payments/schema";
import { standardMaterialCost } from "@/features/products/bom";
import { bomSchema } from "@/features/products/schema";
import { quotationSchema } from "@/features/quotations/schema";
import { salesOrderSchema } from "@/features/sales-orders/schema";
import { workLogSchema } from "@/features/work-logs/schema";
import { Prisma } from "@/generated/prisma/client";
import { EMPTY_LINE } from "@/lib/document-lines";
import {
  decimal,
  integer,
  kanaText,
  masterCode,
  optionalDate,
  optionalDecimal,
  optionalId,
  hasValidCheckDigit,
  optionalRegistrationNumber,
  positiveDecimal,
  requiredDate,
  requiredPhone,
} from "@/lib/fields";
import { formatDate, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { listParams } from "@/lib/list-params";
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

describe("読めない値と、項目どうしの検証", () => {
  const id = "01a255f9-acf6-7169-aff3-7a574f5b34af";
  const payment = {
    customerId: id,
    receivedOn: "2026-12-01",
    method: "TRANSFER",
    amount: "100",
    feeAmount: "",
    payerName: "",
    notes: "",
    allocations: [{ invoiceId: id, amount: "" }],
  };
  const receiptLine = { purchaseOrderLineId: id, deliveredQuantity: "1", rejectedQuantity: "0", rejectReason: "" };
  const receipt = {
    purchaseOrderId: id,
    orderVersion: 1,
    warehouseId: id,
    receiptDate: "2026-12-01",
    deliveryNoteNumber: "",
    notes: "",
    lines: [receiptLine],
  };
  const material = {
    code: "", name: "丸棒", categoryId: id, grade: "", dimensions: "", unit: "kg", standardCost: "1", orderLot: "1",
    safetyStock: "1", reorderPoint: "1", leadTimeDays: "1", defaultSupplierId: "", notes: "",
  };
  const work = {
    operationId: id, employeeId: "", workType: "RUN", workDate: "2026-12-01", startTime: "08:30", endTime: "17:00",
    breakMinutes: "60", goodQuantity: "1", defectQuantity: "", defectCategoryId: "", complete: "NO", notes: "",
  };
  const measurement = {
    standardItemId: "", name: "外径", lowerLimit: "1", upperLimit: "2", unit: "mm", measuredValue: "1.5", judgement: "PASS", notes: "",
  };
  const inspection = {
    type: "FINAL", targetId: id, warehouseId: id, inspectionDate: "2026-12-01", inspectorId: id, standardId: "",
    quantity: "1", notes: "", measurements: [measurement], defects: [],
  };

  it.each<[string, z.ZodType, object, string]>([
    ["入金額", paymentSchema, { ...payment, amount: "" }, "amount"],
    ["入金額", paymentSchema, { ...payment, amount: "abc" }, "amount"],
    ["振込手数料", paymentSchema, { ...payment, feeAmount: "abc" }, "feeAmount"],
    ["消込額", paymentSchema, { ...payment, allocations: [{ invoiceId: id, amount: "-1" }] }, "allocations.0.amount"],
    ["納品数", goodsReceiptSchema, { ...receipt, lines: [{ ...receiptLine, deliveredQuantity: "abc" }] }, "lines.0.deliveredQuantity"],
    ["返品数", goodsReceiptSchema, { ...receipt, lines: [{ ...receiptLine, rejectedQuantity: "" }] }, "lines.0.rejectedQuantity"],
    ["発注点", createMaterialSchema, { ...material, reorderPoint: "" }, "reorderPoint"],
    ["開始時刻", workLogSchema, { ...work, startTime: "" }, "startTime"],
    ["規格の下限", inspectionSchema, { ...inspection, measurements: [{ ...measurement, lowerLimit: "abc" }] }, "measurements.0.lowerLimit"],
  ])("%sが読めない値でも、検証が途中で失敗せず、その項目の誤りだけを示す", (_, schema, input, path) => {
    const result = schema.safeParse(input);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([path]);
  });

  it("振込手数料は、入金額より少なくする", () => {
    const pathsOf = (input: object) => paymentSchema.safeParse(input).error?.issues.map((issue) => issue.path.join("."));
    expect(pathsOf({ ...payment, feeAmount: "100" })).toEqual(["feeAmount"]);
    expect(pathsOf({ ...payment, feeAmount: "880", allocations: [{ invoiceId: id, amount: "980" }] })).toEqual(["feeAmount"]);
    expect(pathsOf({ ...payment, feeAmount: "99", allocations: [{ invoiceId: id, amount: "199" }] })).toBeUndefined();
  });

  const line = { ...EMPTY_LINE, itemId: id, quantity: "1", unitPrice: "100", dueDate: "2026-12-10" };
  const order = {
    customerId: id, quotationId: "", customerOrderNumber: "", salesRepId: "", subject: "追加分", orderDate: "2026-12-08",
    deliveryPlace: "", notes: "", internalNotes: "", lines: [line],
  };
  const quotation = {
    customerId: id, salesRepId: "", subject: "追加分", inquiryDate: "", inquiryNotes: "", issueDate: "2026-12-08", validUntil: "2027-01-07",
    deliveryTerms: "", deliveryPlace: "", paymentTerms: "", notes: "", internalNotes: "", lines: [line],
  };

  it.each<[string, z.ZodType, object, string[]]>([
    ["単価と、製品の選択", quotationSchema, { ...quotation, lines: [{ ...line, itemId: "", unitPrice: "" }] }, ["lines.0.unitPrice", "lines.0.name"]],
    ["単価と、有効期限の前後", quotationSchema, { ...quotation, validUntil: "2026-12-01", lines: [{ ...line, unitPrice: "" }] }, ["lines.0.unitPrice", "validUntil"]],
    ["単価と、納期の前後", salesOrderSchema, { ...order, lines: [{ ...line, unitPrice: "", dueDate: "2026-12-01" }] }, ["lines.0.unitPrice", "lines.0.dueDate"]],
    ["終了時刻と、不良の分類", workLogSchema, { ...work, endTime: "", defectQuantity: "1" }, ["endTime", "defectCategoryId"]],
    ["検査数と、倉庫", inspectionSchema, { ...inspection, quantity: "", warehouseId: "" }, ["quantity", "warehouseId"]],
  ])("%sの誤りを、一度に示す", (_, schema, input, paths) => {
    const result = schema.safeParse(input);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual(paths);
  });

  it("画面を通らずに届いた、形の違う内容も、検証が途中で失敗せずに断る", () => {
    for (const schema of [quotationSchema, salesOrderSchema, workLogSchema, inspectionSchema, paymentSchema]) {
      for (const input of [undefined, null, "", [], {}, { lines: null }, { lines: [null] }, { measurements: [1] }]) {
        expect(schema.safeParse(input).success).toBe(false);
      }
    }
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
    expect(optionalRegistrationNumber.parse("t8000000000001")).toBe("T8000000000001");
    // 1 桁目は、残りの 12 桁から求める検査用の数字
    expect(optionalRegistrationNumber.safeParse("T0000000000001").success).toBe(false);
    expect(hasValidCheckDigit("T9000000000000")).toBe(true);
    expect(hasValidCheckDigit("T0000000000000")).toBe(false);
    expect(hasValidCheckDigit("T7000012050002")).toBe(true);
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

describe("日付の入力", () => {
  const message = "1900年から2099年までの日付を入力してください";

  it.each(["1900-01-01", "2028-02-29", "2099-12-31"])("%s は入力できる", (value) => {
    expect(requiredDate("納期").parse(value)).toBe(value);
    expect(optionalDate.parse(value)).toBe(value);
    expect(listParams.date.parse(value)).toBe(value);
  });

  // 年の打ち間違い。期間の日付を並べる処理が、終わらなくなっていた
  it.each(["0001-01-01", "0026-12-08", "1899-12-31", "2100-01-01", "9999-12-31", "2027-02-29", "2026-13-01"])(
    "%s は断り、一覧の条件では指定がないものとして扱う",
    (value) => {
      expect(requiredDate("納期").safeParse(value).error?.issues[0]?.message).toBe(message);
      expect(optionalDate.safeParse(value).error?.issues[0]?.message).toBe(message);
      expect(calendarDaySchema.shape.to.safeParse(value).error?.issues[0]?.message).toBe(message);
      expect(listParams.date.parse(value)).toBe("");
    },
  );

  it("空欄", () => {
    expect(requiredDate("納期").safeParse("").error?.issues[0]?.message).toBe("納期を入力してください");
    expect(optionalDate.parse("")).toBeNull();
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
