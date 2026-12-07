import { GlobalSearch } from "@/components/shell/global-search";
import { MobileNav } from "@/components/shell/mobile-nav";
import { NotificationCenter } from "@/components/shell/notification-center";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import { UserMenu } from "@/components/shell/user-menu";
import { getNotifications } from "@/features/notifications/service";
import { getCompanySetting } from "@/features/settings/service";
import { formatDateTime } from "@/lib/format";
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
    <div className="min-h-screen lg:pl-60">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-4 py-2 text-sm focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        本文へ移動
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <SidebarNav companyName={company.name} groups={groups} />
      </aside>

      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-card px-4 lg:px-6">
        <MobileNav companyName={company.name} groups={groups} />
        <GlobalSearch />
        <div className="ml-auto flex items-center gap-1">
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
      </header>

      <main id="main" className="px-4 py-5 lg:px-6">
        {children}
      </main>
    </div>
  );
}
