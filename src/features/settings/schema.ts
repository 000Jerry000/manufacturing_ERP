import { z } from "zod";
import {
  REGISTRATION_NUMBER_MESSAGE,
  optionalEmail,
  optionalPhone,
  optionalText,
  postalCode,
  registrationNumberPattern,
  requiredPhone,
  requiredText,
} from "@/lib/fields";

export const companySettingSchema = z.object({
  name: requiredText("会社名", 100),
  nameKana: optionalText(100),
  representative: optionalText(100),
  postalCode,
  address: requiredText("住所", 200),
  phone: requiredPhone,
  fax: optionalPhone,
  email: optionalEmail,
  invoiceRegistrationNumber: z
    .string()
    .trim()
    .regex(registrationNumberPattern, REGISTRATION_NUMBER_MESSAGE),
  bankName: optionalText(50),
  bankBranch: optionalText(50),
  bankAccountType: z.enum(["普通", "当座"]),
  bankAccountNumber: z
    .string()
    .trim()
    .regex(/^(\d{7})?$/, "7桁の半角数字で入力してください"),
  bankAccountHolder: optionalText(100),
  fiscalYearStartMonth: z.number().int().min(1).max(12),
});

export type CompanySettingInput = z.output<typeof companySettingSchema>;

export const COMPANY_SETTING_LABELS: Record<keyof CompanySettingInput, string> = {
  name: "会社名",
  nameKana: "会社名(カナ)",
  representative: "代表者",
  postalCode: "郵便番号",
  address: "住所",
  phone: "電話番号",
  fax: "FAX番号",
  email: "メールアドレス",
  invoiceRegistrationNumber: "適格請求書発行事業者 登録番号",
  bankName: "銀行名",
  bankBranch: "支店名",
  bankAccountType: "口座種別",
  bankAccountNumber: "口座番号",
  bankAccountHolder: "口座名義",
  fiscalYearStartMonth: "期首月",
};
