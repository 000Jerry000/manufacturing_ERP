import { z } from "zod";
import type { SalesRecognition, TaxRounding } from "@/generated/prisma/enums";
import {
  enumOf,
  kanaText,
  masterCode,
  optionalDecimal,
  optionalEmail,
  optionalId,
  optionalPhone,
  optionalText,
  postalCode,
  requiredPhone,
  requiredText,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { PAYMENT_ORDER_MESSAGE, isPaymentAfterClosing, paymentTermsFields } from "@/lib/payment-terms";

export const TAX_ROUNDING_LABELS: Record<TaxRounding, string> = {
  FLOOR: "切り捨て",
  ROUND: "四捨五入",
  CEIL: "切り上げ",
};

export const SALES_RECOGNITION_LABELS: Record<SalesRecognition, string> = {
  SHIPMENT: "出荷基準",
  ACCEPTANCE: "検収基準",
};

const fields = z.object({
  name: requiredText("得意先名", 100),
  nameKana: kanaText("フリガナ"),
  postalCode,
  address: requiredText("住所", 200),
  phone: requiredPhone,
  fax: optionalPhone,
  email: optionalEmail,
  contactDepartment: optionalText(50),
  contactName: optionalText(100),
  salesRepId: optionalId,
  ...paymentTermsFields,
  taxRounding: enumOf(TAX_ROUNDING_LABELS, "消費税の端数処理"),
  salesRecognition: enumOf(SALES_RECOGNITION_LABELS, "売上計上基準"),
  creditLimit: optionalDecimal({ label: "与信限度額", integerDigits: 12, scale: 0 }),
  notes: optionalText(1000),
});

const paymentOrder = { path: ["paymentDay"], message: PAYMENT_ORDER_MESSAGE };

export const createCustomerSchema = fields
  .extend({ code: masterCode(20) })
  .refine(isPaymentAfterClosing, paymentOrder);

export const updateCustomerSchema = versionedInput(fields.refine(isPaymentAfterClosing, paymentOrder));

export type CustomerFormValues = z.input<typeof createCustomerSchema>;
export type CreateCustomerInput = z.output<typeof createCustomerSchema>;
export type CustomerInput = z.output<typeof fields>;

export const customerListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["active", "inactive", "all"], "active"),
  sort: listParams.choice(["code", "nameKana", "updatedAt"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type CustomerListParams = z.output<typeof customerListSchema>;
