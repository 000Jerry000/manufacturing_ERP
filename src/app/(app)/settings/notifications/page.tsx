import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { PolicyForm } from "@/features/notifications/policy-form";
import { getNotificationPolicies } from "@/features/notifications/service";
import { SettingsNav } from "@/features/settings/settings-nav";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "会社全体の通知" };

export default async function NotificationPoliciesPage() {
  const { permissions } = await requirePermission("settings.view");
  const policies = await getNotificationPolicies();
  return (
    <>
      <PageHeader
        title="会社全体の通知"
        description="画面の右上に届く通知を、種類ごとに送るかどうか決めます。必須にしなかった種類は、利用者が自分の設定で止められます。"
        trail={[{ label: "システム管理" }]}
      />
      <SettingsNav current="/settings/notifications" />
      <PolicyForm key={JSON.stringify(policies)} policies={policies} canEdit={permissions.has("settings.edit")} />
    </>
  );
}
