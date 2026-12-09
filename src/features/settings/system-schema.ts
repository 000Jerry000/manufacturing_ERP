import { z } from "zod";

/** 分析で注意を促す基準と、入力の初期値。自社情報とは別の画面で変更する */

const whole = (label: string, min: number, max: number) =>
  z
    .number(`${label}を入力してください`)
    .int("整数で入力してください")
    .min(min, `${min}以上で入力してください`)
    .max(max, `${max}以下で入力してください`);

export const systemSettingSchema = z.object({
  overtimeLimitHours: whole("残業の上限", 1, 100),
  efficiencyAlertRate: whole("能率の下限", 1, 100),
  slowMovingDays: whole("滞留とみなす日数", 1, 730),
  reorderUsageDays: whole("使った数を調べる日数", 7, 365),
  quotationValidDays: whole("見積の有効日数", 1, 365),
});

export type SystemSettingInput = z.output<typeof systemSettingSchema>;

export const SYSTEM_SETTING_LABELS: Record<keyof SystemSettingInput, string> = {
  overtimeLimitHours: "1か月の残業の上限(時間)",
  efficiencyAlertRate: "能率の下限(%)",
  slowMovingDays: "滞留とみなす日数(日)",
  reorderUsageDays: "使った数を調べる日数(日)",
  quotationValidDays: "見積の有効日数(日)",
};
