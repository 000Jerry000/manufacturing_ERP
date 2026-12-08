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
        description="分析で注意を促す基準と、入力の初期値です。変更すると、過去の期間の分析にも新しい基準を使います。"
        trail={[{ label: "システム管理" }]}
      />
      <SettingsNav current="/settings/system" />
      <SystemSettingForm setting={await getSystemSetting()} canEdit={permissions.has("settings.edit")} />
    </>
  );
}
