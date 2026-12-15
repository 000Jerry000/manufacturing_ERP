import { z } from "zod";

/** 業務の進め方と、分析で注意を促す基準、入力の初期値。自社情報とは別の画面で変更する */

const whole = (label: string, min: number, max: number) =>
  z
    .number(`${label}を入力してください`)
    .int("整数で入力してください")
    .min(min, `${min}以上で入力してください`)
    .max(max, `${max}以下で入力してください`);

/** 業務の進め方。会社の規模や体制に合わせて、確認の手順や、ほかの業務との連動を省ける */
const flowFields = {
  requiresQuotationApproval: z.boolean(),
  requiresPurchaseApproval: z.boolean(),
  requiresFinalInspection: z.boolean(),
  linksInventory: z.boolean(),
  linksAttendance: z.boolean(),
  usesFlowMenu: z.boolean(),
};

export type FlowSetting = { [Key in keyof typeof flowFields]: boolean };

const fields = z.object({
  ...flowFields,
  overtimeLimitHours: whole("残業の上限", 1, 100),
  efficiencyAlertRate: whole("能率の下限", 1, 100),
  slowMovingDays: whole("滞留とみなす日数", 1, 730),
  reorderUsageDays: whole("使った数を調べる日数", 7, 365),
  quotationValidDays: whole("見積の有効日数", 1, 365),
  quotationProfitRate: whole("見積の管理費と利益", 0, 500),
});

export const systemSettingSchema = fields.refine((value) => value.requiresFinalInspection || !value.linksInventory, {
  path: ["requiresFinalInspection"],
  message: "在庫を動かす場合は、使った部材と合格数を最終検査で確かめるため、省けません",
});

export type SystemSettingInput = z.output<typeof systemSettingSchema>;

export const SYSTEM_SETTING_LABELS: Record<keyof SystemSettingInput, string> = {
  overtimeLimitHours: "1か月の残業の上限(時間)",
  efficiencyAlertRate: "能率の下限(%)",
  slowMovingDays: "滞留とみなす日数(日)",
  reorderUsageDays: "使った数を調べる日数(日)",
  quotationValidDays: "見積の有効日数(日)",
  quotationProfitRate: "見積の管理費と利益(%)",
  requiresQuotationApproval: "見積の承認",
  requiresPurchaseApproval: "発注の承認",
  requiresFinalInspection: "完成のときの最終検査",
  linksInventory: "受注の製造と在庫の連動",
  linksAttendance: "作業時間と勤怠の照合",
  usesFlowMenu: "仕事の流れの順のメニュー",
};
