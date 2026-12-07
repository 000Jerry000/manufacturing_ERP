import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/inspections", label: "検査一覧" },
  { href: "/inspections/waiting", label: "検査待ち" },
];

export const InspectionNav = ({ current }: { current: string }) => (
  <SubNav label="品質検査の画面" current={current} items={ITEMS} />
);
