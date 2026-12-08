import { cookies } from "next/headers";
import { AppFrame } from "@/components/shell/app-frame";
import { GlobalSearch } from "@/components/shell/global-search";
import { MainContent } from "@/components/shell/main-content";
import { SIDEBAR_COOKIE } from "@/components/shell/navigation-state";
import { NotificationCenter } from "@/components/shell/notification-center";
import { UserMenu } from "@/components/shell/user-menu";
import { getNotifications } from "@/features/notifications/service";
import { getCompanySetting } from "@/features/settings/service";
import { formatDateTime, formatLongDate } from "@/lib/format";
import { visibleNavigation } from "@/lib/navigation";
import { requireUser } from "@/server/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const [company, notifications] = await Promise.all([
    getCompanySetting(),
    getNotifications(user.id),
  ]);
  const groups = visibleNavigation(user.permissions);

  return (
    <AppFrame
      companyName={company.name}
      groups={groups}
      defaultRail={(await cookies()).get(SIDEBAR_COOKIE)?.value === "rail"}
      toolbar={
        <>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-1">
            <span className="mr-2 text-xs whitespace-nowrap text-muted-foreground tabular-nums max-xl:hidden">
              {formatLongDate(new Date())}
            </span>
            <NotificationCenter
              unreadCount={notifications.unreadCount}
              items={notifications.items.map((item) => ({
                id: item.id,
                title: item.title,
                body: item.body,
                href: item.href,
                isRead: item.readAt !== null,
                createdAt: formatDateTime(item.createdAt),
              }))}
            />
            <UserMenu name={user.name} email={user.email} roleNames={user.roleNames} />
          </div>
        </>
      }
    >
      <MainContent>{children}</MainContent>
    </AppFrame>
  );
}
