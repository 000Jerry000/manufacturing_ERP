import { z } from "zod";
import type { SupplierCategory } from "@/generated/prisma/enums";
import {
  enumOf,
  kanaText,
  masterCode,
  optionalEmail,
  optionalPhone,
  optionalRegistrationNumber,
  optionalText,
  postalCode,
  requiredPhone,
  requiredText,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { PAYMENT_ORDER_MESSAGE, isPaymentAfterClosing, paymentTermsFields } from "@/lib/payment-terms";

export const SUPPLIER_CATEGORY_LABELS: Record<SupplierCategory, string> = {
  MATERIAL: "材料仕入",
  PARTS: "部品仕入",
  SUBCONTRACT: "外注加工",
};

const fields = z.object({
  name: requiredText("仕入先名", 100),
  nameKana: kanaText("フリガナ"),
  category: enumOf(SUPPLIER_CATEGORY_LABELS, "区分"),
  postalCode,
  address: requiredText("住所", 200),
  phone: requiredPhone,
  fax: optionalPhone,
  email: optionalEmail,
  contactDepartment: optionalText(50),
  contactName: optionalText(100),
  invoiceRegistrationNumber: optionalRegistrationNumber,
  ...paymentTermsFields,
  notes: optionalText(1000),
});

const paymentOrder = { path: ["paymentDay"], message: PAYMENT_ORDER_MESSAGE };

export const createSupplierSchema = fields
  .extend({ code: masterCode(20) })
  .refine(isPaymentAfterClosing, paymentOrder);

export const updateSupplierSchema = versionedInput(fields.refine(isPaymentAfterClosing, paymentOrder));

export type SupplierFormValues = z.input<typeof createSupplierSchema>;
export type CreateSupplierInput = z.output<typeof createSupplierSchema>;
export type SupplierInput = z.output<typeof fields>;

const categories = Object.keys(SUPPLIER_CATEGORY_LABELS) as SupplierCategory[];

export const supplierListSchema = z.object({
  q: listParams.text,
  category: listParams.choice(["ALL", ...categories] as ["ALL", ...SupplierCategory[]], "ALL"),
  status: listParams.choice(["active", "inactive", "all"], "active"),
  sort: listParams.choice(["code", "nameKana", "updatedAt"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type SupplierListParams = z.output<typeof supplierListSchema>;
