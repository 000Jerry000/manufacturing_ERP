import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { CompanySettingForm } from "@/features/settings/company-setting-form";
import { getCompanySetting } from "@/features/settings/service";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "自社情報" };

export default async function SettingsPage() {
  const user = await requirePermission("settings.view");
  const setting = await getCompanySetting();
  return (
    <>
      <PageHeader
        title="自社情報"
        description="見積書・納品書・請求書などの帳票に印字する、自社の情報です。"
        trail={[{ label: "システム管理" }]}
      />
      <CompanySettingForm setting={setting} canEdit={user.permissions.has("settings.edit")} />
    </>
  );
}
