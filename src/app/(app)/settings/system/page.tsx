import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { getSystemSetting } from "@/features/settings/service";
import { SettingsNav } from "@/features/settings/settings-nav";
import { SystemSettingForm } from "@/features/settings/system-setting-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "業務の基準" };

export default async function SystemSettingsPage() {
  const { permissions } = await requirePermission("settings.view");
  return (
    <>
      <PageHeader
        title="業務の基準"
        description="承認や検査、在庫との連動を行うかどうかと、分析で注意を促す基準、入力の初期値です。分析の基準を変えると、過去の期間の分析にも新しい基準を使います。"
      />
      <SettingsNav current="/settings/system" />
      <SystemSettingForm setting={await getSystemSetting()} canEdit={permissions.has("settings.edit")} />
    </>
  );
}
