import { z } from "zod";
import type { NotificationCategory } from "@/generated/prisma/enums";
import { listParams } from "@/lib/list-params";

export const NOTIFICATION_CATEGORIES: Record<NotificationCategory, { label: string; description: string }> = {
  APPROVAL_REQUEST: { label: "承認の依頼", description: "見積、発注、勤怠などの承認を頼まれたとき" },
  APPROVAL_RESULT: { label: "申請の結果", description: "自分の申請が承認されたとき、差し戻されたとき" },
  ASSIGNMENT: { label: "担当の割り当て", description: "製造の工程や不適合の対策の担当になったとき" },
  SALES: { label: "受注と出荷", description: "受注が確定したとき、受注した製品が完成したとき、出荷したとき" },
  PRODUCTION: { label: "製造の進み具合", description: "製造指示が発行されたとき、すべての工程が終わったとき" },
  PURCHASING: { label: "購買と入荷", description: "購買依頼が発注を待っているとき、入荷した品物を返品したとき" },
  QUALITY: { label: "品質", description: "不適合が報告されたとき" },
  ACCOUNT: { label: "ロールと権限", description: "自分のロールや、使える機能が変わったとき" },
  ALERT: {
    label: "期限と在庫の警告",
    description: "在庫が安全在庫を下回ったとき、請求の支払期限・発注の納期・製造の必要日を過ぎたとき",
  },
};

export const NOTIFICATION_CATEGORY_KEYS = Object.keys(NOTIFICATION_CATEGORIES) as [
  NotificationCategory,
  ...NotificationCategory[],
];

export const notificationListSchema = z.object({
  q: listParams.text,
  category: listParams.choice(["ALL", ...NOTIFICATION_CATEGORY_KEYS], "ALL"),
  status: listParams.choice(["ALL", "UNREAD", "READ"], "ALL"),
  page: listParams.page,
  size: listParams.size,
});

export type NotificationListParams = z.output<typeof notificationListSchema>;

const category = z.enum(NOTIFICATION_CATEGORY_KEYS);

const unique = (rows: { category: string }[]) => new Set(rows.map((row) => row.category)).size === rows.length;

export const preferencesSchema = z.object({
  preferences: z.array(z.object({ category, isEnabled: z.boolean() })).refine(unique, "同じ種類が重複しています"),
});

export const policiesSchema = z.object({
  policies: z
    .array(
      z
        .object({ category, isEnabled: z.boolean(), isRequired: z.boolean() })
        .refine((row) => row.isEnabled || !row.isRequired, "通知しない種類は、必須にできません"),
    )
    .length(NOTIFICATION_CATEGORY_KEYS.length, "すべての種類を指定してください")
    .refine(unique, "同じ種類が重複しています"),
});

export type PreferencesInput = z.output<typeof preferencesSchema>;
export type PoliciesInput = z.output<typeof policiesSchema>;
