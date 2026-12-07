import { z } from "zod";

const optionalText = (max: number) =>
  z.string().trim().max(max, `${max}文字以内で入力してください`);
const requiredText = (label: string, max: number) =>
  optionalText(max).min(1, `${label}を入力してください`);
const phone = z
  .string()
  .trim()
  .regex(/^(0\d{1,4}-\d{1,4}-\d{3,4})?$/, "ハイフン付きの半角数字で入力してください");

export const companySettingSchema = z.object({
  name: requiredText("会社名", 100),
  nameKana: optionalText(100),
  representative: optionalText(100),
  postalCode: z.string().trim().regex(/^\d{3}-\d{4}$/, "「123-4567」の形式で入力してください"),
  address: requiredText("住所", 200),
  phone: phone.min(1, "電話番号を入力してください"),
  fax: phone,
  email: z.union([z.literal(""), z.email("メールアドレスの形式で入力してください").max(254)]),
  invoiceRegistrationNumber: z
    .string()
    .trim()
    .regex(/^T\d{13}$/, "「T」と13桁の半角数字で入力してください"),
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
