import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { SaleType } from "@/generated/prisma/enums";
import { optionalDecimal, positiveDecimal, requiredDate, requiredText, versionedId } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const SALE_TYPE_LABELS: Record<SaleType, string> = {
  SALE: "売上",
  RETURN: "返品",
  DISCOUNT: "値引",
  CHARGE: "追加請求",
};

export const SALE_STATUS = {
  UNBILLED: { label: "未請求", tone: "warning" },
  BILLED: { label: "請求済", tone: "success" },
  REVERSED: { label: "取消", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type SaleStatus = keyof typeof SALE_STATUS;

export const acceptShipmentSchema = versionedId.extend({ acceptedOn: requiredDate("検収日") });
export type AcceptShipmentInput = z.output<typeof acceptShipmentSchema>;

const reason = requiredText("理由", 300);

/** 戻ってきた製品を、在庫に戻さず廃棄する選択肢 */
export const SCRAP = "SCRAP";

/** 返品。売上の明細ごとに、戻ってきた数を入力する */
export const salesReturnSchema = z
  .object({
    originalId: z.uuid(),
    salesDate: requiredDate("返品日"),
    /** 在庫に戻す倉庫。廃棄する場合は null になる */
    warehouseId: z
      .union([z.literal(SCRAP), z.uuid()], "戻ってきた製品の扱いを選択してください")
      .transform((value) => (value === SCRAP ? null : value)),
    reason,
    /** 返品した数を受注残に戻し、代わりの品を出荷する */
    reship: z
      .enum(["NO", "YES"], "代わりの品を出荷するかを選択してください")
      .default("NO")
      .transform((value) => value === "YES"),
    lines: z
      .array(
        z.object({
          saleLineId: z.uuid(),
          quantity: optionalDecimal({ label: "返品数", integerDigits: 11, scale: 3 }).transform((value) => value ?? "0"),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine((value) => value.lines.some((row) => row.quantity !== "0"), {
    path: ["lines"],
    message: "返品する明細の数を入力してください",
  });

export type SalesReturnFormValues = z.input<typeof salesReturnSchema>;
export type SalesReturnInput = z.output<typeof salesReturnSchema>;

export const salesDiscountSchema = z.object({
  originalId: z.uuid(),
  salesDate: requiredDate("値引日"),
  amount: positiveDecimal({ label: "値引額", integerDigits: 11, scale: 0 }),
  taxRate: z.enum(["0", "8", "10"], "税率を選択してください").transform(Number),
  reason,
});

export type SalesDiscountInput = z.output<typeof salesDiscountSchema>;

/**
 * 追加請求。型代・送料・設計費など、受注に付けて請求する出荷によらない売上。
 * 売上を選んだ場合は、単価の訂正による増額として、その売上に結び付ける
 */
export const salesChargeSchema = z.object({
  salesOrderId: z.uuid(),
  originalId: z
    .union([z.literal(""), z.uuid()])
    .optional()
    .transform((value) => value || null),
  salesDate: requiredDate("計上日"),
  name: requiredText("品名", 100),
  quantity: positiveDecimal({ label: "数量", integerDigits: 11, scale: 3 }),
  unit: requiredText("単位", 10),
  unitPrice: positiveDecimal({ label: "単価", integerDigits: 12, scale: 2 }),
  taxRate: z.enum(["0", "8", "10"], "税率を選択してください").transform(Number),
  reason,
});

export type SalesChargeInput = z.output<typeof salesChargeSchema>;

/** 売上は変更しないので、版の確認は行わない。二重の取消は DB の一意制約でも防ぐ */
export const reverseSaleSchema = z.object({ id: z.uuid(), reason: requiredText("理由", 300) });

const types = Object.keys(SALE_TYPE_LABELS) as SaleType[];
const statuses = Object.keys(SALE_STATUS) as SaleStatus[];

export const saleListSchema = z.object({
  q: listParams.text,
  type: listParams.choice(["ALL", ...types] as ["ALL", ...SaleType[]], "ALL"),
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...SaleStatus[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "salesDate", "amount"], "salesDate"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type SaleListParams = z.output<typeof saleListSchema>;
