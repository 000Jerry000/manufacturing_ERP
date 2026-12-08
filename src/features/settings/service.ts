import "server-only";
import { cache } from "react";
import {
  COMPANY_SETTING_LABELS,
  type CompanySettingInput,
  companySettingSchema,
} from "@/features/settings/schema";
import { diffChanges } from "@/lib/audit";
import { writeAudit } from "@/server/audit";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";

export const getCompanySetting = cache(async (): Promise<CompanySettingInput> => {
  const row = await db.companySetting.findUniqueOrThrow({ where: { id: 1 } });
  return companySettingSchema.parse({
    ...row,
    supplierOnTimeTarget: row.supplierOnTimeTarget.toString(),
    supplierDefectLimit: row.supplierDefectLimit.toString(),
  });
});

export async function updateCompanySetting(context: ServiceContext, input: CompanySettingInput) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM company_settings WHERE id = 1 FOR UPDATE`;
    const before = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    const changes = diffChanges<Record<string, unknown>>(before, input, COMPANY_SETTING_LABELS);
    if (Object.keys(changes).length === 0) return;

    await tx.companySetting.update({ where: { id: 1 }, data: input });
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "companySetting",
      entityId: "1",
      entityLabel: input.name,
      summary: "自社情報を変更しました",
      changes,
    });
  });
}
