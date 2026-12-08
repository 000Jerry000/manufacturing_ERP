import { z } from "zod";
import {
  REGISTRATION_NUMBER_MESSAGE,
  decimal,
  optionalEmail,
  optionalPhone,
  optionalText,
  postalCode,
  registrationNumberPattern,
  requiredPhone,
  requiredText,
} from "@/lib/fields";
import { toDecimal } from "@/lib/money";

const percent = (label: string) =>
  decimal({ label, integerDigits: 3, scale: 2 }).refine((value) => toDecimal(value).lte(100), "100以下で入力してください");

const minutes = (label: string, max: number, min = 0) =>
  z
    .number(`${label}を入力してください`)
    .int("整数で入力してください")
    .min(min, `${min}以上で入力してください`)
    .max(max, `${max}以下で入力してください`);

const workTime = (label: string) => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, `${label}を入力してください`);

export const companySettingSchema = z
  .object({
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
    workStartTime: workTime("始業時刻"),
    workEndTime: workTime("終業時刻"),
    breakMinutes: minutes("休憩時間", 240),
    breakAfterMinutes: minutes("休憩を差し引く勤務時間", 1440),
    overtimeAfterMinutes: minutes("残業とする勤務時間", 1440, 60),
    supplierOnTimeTarget: percent("納期遵守率の目標"),
    supplierDefectLimit: percent("不良率の上限"),
  })
  .refine((value) => value.workStartTime < value.workEndTime, {
    path: ["workEndTime"],
    message: "始業時刻より後の時刻を入力してください",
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
  workStartTime: "始業時刻",
  workEndTime: "終業時刻",
  breakMinutes: "休憩時間(分)",
  breakAfterMinutes: "休憩を差し引く勤務時間(分)",
  overtimeAfterMinutes: "残業とする勤務時間(分)",
  supplierOnTimeTarget: "納期遵守率の目標(%)",
  supplierDefectLimit: "不良率の上限(%)",
};
