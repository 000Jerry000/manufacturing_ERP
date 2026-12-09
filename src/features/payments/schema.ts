import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { enumOf, optionalDecimal, optionalText, positiveDecimal, requiredDate, requiredId, versionedId } from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { Decimal, sum, toDecimal } from "@/lib/money";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  TRANSFER: "銀行振込",
  ELECTRONIC_CLAIM: "電子記録債権",
  CHECK: "小切手",
  CASH: "現金",
};

export const PAYMENT_STATUS = {
  APPLIED: { label: "消込済", tone: "success" },
  UNAPPLIED: { label: "未消込あり", tone: "warning" },
  CANCELLED: { label: "取消", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type PaymentStatus = keyof typeof PAYMENT_STATUS;

const yen = { integerDigits: 11, scale: 0 };

/** 入力の途中でも合計を出せるように、数値でない間は 0 とみなす */
export const enteredYen = (value: string): Decimal => {
  const parsed = optionalDecimal({ label: "金額", ...yen }).safeParse(value);
  return toDecimal((parsed.success && parsed.data) || 0);
};

/** 支払期限の早い順に並んだ請求へ、入金を先頭から割り当てる。割り当てがない請求は空欄にする */
export function distribute(available: Decimal, outstanding: string[]): string[] {
  let rest = available;
  return outstanding.map((value) => {
    const amount = Decimal.min(rest, value);
    rest = rest.sub(amount);
    return amount.gt(0) ? amount.toString() : "";
  });
}

const allocations = z
  .array(
    z.object({
      invoiceId: z.uuid(),
      /** 空欄は、この請求には消し込まないことを表す */
      amount: optionalDecimal({ label: "消込額", ...yen }).transform((value) => value ?? "0"),
    }),
  )
  .max(200);

export const paymentSchema = z
  .object({
    customerId: requiredId("得意先"),
    receivedOn: requiredDate("入金日"),
    method: enumOf(PAYMENT_METHOD_LABELS, "入金方法"),
    amount: positiveDecimal({ label: "入金額", ...yen }),
    feeAmount: optionalDecimal({ label: "振込手数料", ...yen }).transform((value) => value ?? "0"),
    payerName: optionalText(100),
    notes: optionalText(1000),
    allocations,
  })
  .superRefine((value, context) => {
    if (value.method !== "TRANSFER" && value.feeAmount !== "0") {
      context.addIssue({ code: "custom", path: ["feeAmount"], message: "振込手数料は、銀行振込の場合だけ入力できます" });
    } else if (toDecimal(value.feeAmount).gte(toDecimal(value.amount))) {
      // 得意先が負担せずに差し引いた手数料なので、入金額を超えることはない
      context.addIssue({ code: "custom", path: ["feeAmount"], message: "振込手数料は、入金額より少なくしてください" });
    }
    if (sum(value.allocations.map((row) => row.amount)).gt(toDecimal(value.amount).add(toDecimal(value.feeAmount)))) {
      context.addIssue({
        code: "custom",
        path: ["allocations"],
        message: "消込額の合計が、入金額と振込手数料の合計を超えています",
      });
    }
  });

export type PaymentFormValues = z.input<typeof paymentSchema>;
export type PaymentInput = z.output<typeof paymentSchema>;

/** 登録済みの入金のうち、残っている分を請求に割り当てる */
export const allocatePaymentSchema = versionedId.extend({
  allocations: allocations.refine((rows) => rows.some((row) => row.amount !== "0"), "消し込む請求の金額を入力してください"),
});

export type AllocatePaymentInput = z.output<typeof allocatePaymentSchema>;

const methods = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[];
const statuses = Object.keys(PAYMENT_STATUS) as PaymentStatus[];

export const paymentListSchema = z.object({
  q: listParams.text,
  method: listParams.choice(["ALL", ...methods] as ["ALL", ...PaymentMethod[]], "ALL"),
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...PaymentStatus[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "receivedOn", "amount"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type PaymentListParams = z.output<typeof paymentListSchema>;
