import "server-only";
import { cache } from "react";
import { COMPANY_SETTING_LABELS, type CompanySettingInput, companySettingSchema } from "@/features/settings/schema";
import {
  type FlowSetting,
  SYSTEM_SETTING_LABELS,
  type SystemSettingInput,
  systemSettingSchema,
} from "@/features/settings/system-schema";
import { diffChanges } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import type { ServiceContext } from "@/server/context";
import { type DbClient, db } from "@/server/db";

/** 1 行だけの表。1 回の表示の中では、何度使っても 1 回だけ読み込む */
const loadSetting = cache(() => db.companySetting.findUniqueOrThrow({ where: { id: 1 } }));

/** 業務の進め方、分析の基準、入力の初期値 */
export const getSystemSetting = async (): Promise<SystemSettingInput> => systemSettingSchema.parse(await loadSetting());

/** 登録の処理の中で使う、業務の進め方。表示用の保存を使わず、いまの設定を読み込む */
export const loadFlowSetting = (client: DbClient): Promise<FlowSetting> =>
  client.companySetting.findUniqueOrThrow({
    where: { id: 1 },
    select: {
      requiresQuotationApproval: true,
      requiresPurchaseApproval: true,
      requiresFinalInspection: true,
      linksInventory: true,
      linksAttendance: true,
      usesFlowMenu: true,
    },
  });

export const getCompanySetting = cache(async (): Promise<CompanySettingInput> => {
  const row = await loadSetting();
  return companySettingSchema.parse({
    ...row,
    supplierOnTimeTarget: row.supplierOnTimeTarget.toString(),
    supplierDefectLimit: row.supplierDefectLimit.toString(),
  });
});

async function updateSetting<Input extends CompanySettingInput | SystemSettingInput>(
  context: ServiceContext,
  input: Input,
  labels: Record<keyof Input, string>,
  noun: string,
) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM company_settings WHERE id = 1 FOR UPDATE`;
    const before = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    const changes = diffChanges<Record<string, unknown>>(before, input, labels);
    if (Object.keys(changes).length === 0) return;

    await tx.companySetting.update({ where: { id: 1 }, data: input });
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "companySetting",
      entityId: "1",
      entityLabel: noun,
      summary: `${noun}を変更しました`,
      changes,
    });
  });
}

export const updateCompanySetting = (context: ServiceContext, input: CompanySettingInput) =>
  updateSetting(context, input, COMPANY_SETTING_LABELS, "自社情報");

export const updateSystemSetting = (context: ServiceContext, input: SystemSettingInput) =>
  updateSetting(context, input, SYSTEM_SETTING_LABELS, "業務の基準");
