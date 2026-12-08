import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/settings", label: "自社情報" },
  { href: "/settings/system", label: "業務の基準" },
  { href: "/settings/notifications", label: "会社全体の通知" },
] as const;

export const SettingsNav = ({ current }: { current: (typeof ITEMS)[number]["href"] }) => (
  <SubNav label="設定の切り替え" current={current} items={[...ITEMS]} />
);
