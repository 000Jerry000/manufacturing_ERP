import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { PreferenceForm } from "@/features/notifications/preference-form";
import { getNotificationPreferences } from "@/features/notifications/service";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "通知の設定" };

export default async function NotificationSettingsPage() {
  const user = await requireUser();
  const preferences = await getNotificationPreferences(user.id);
  return (
    <>
      <PageHeader
        title="通知の設定"
        description="自分が受け取る通知を選びます。止めた種類は、これから届かなくなります。届いた通知はそのまま残ります。"
        trail={[{ label: "通知", href: "/notifications" }]}
      />
      {/* 保存したあとの内容から編集を始められるよう、内容が変わったら作り直す */}
      <PreferenceForm key={JSON.stringify(preferences)} preferences={preferences} />
    </>
  );
}
