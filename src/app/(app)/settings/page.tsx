import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { CompanySettingForm } from "@/features/settings/company-setting-form";
import { getCompanySetting } from "@/features/settings/service";
import { SettingsNav } from "@/features/settings/settings-nav";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "自社情報" };

export default async function SettingsPage() {
  const user = await requirePermission("settings.view");
  const setting = await getCompanySetting();
  return (
    <>
      <PageHeader
        title="自社情報"
        description="帳票に印字する自社の情報と、勤怠の計算や仕入先の評価に使う基準です。"
        trail={[{ label: "システム管理" }]}
      />
      <SettingsNav current="/settings" />
      <CompanySettingForm setting={setting} canEdit={user.permissions.has("settings.edit")} />
    </>
  );
}
