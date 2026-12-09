import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/sales", label: "売上一覧" },
  { href: "/sales/acceptance", label: "検収待ち" },
  { href: "/sales/summary", label: "集計" },
  { href: "/sales/prior", label: "導入前の売上" },
];

export const SalesNav = ({ current }: { current: string }) => <SubNav label="売上の画面" current={current} items={ITEMS} />;
