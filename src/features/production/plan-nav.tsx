import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/production-plans", label: "日程と負荷" },
  { href: "/production-plans/capacity", label: "能力と遅れ" },
  { href: "/production-plans/orders", label: "受注の手配" },
  { href: "/production-plans/requirements", label: "材料と半製品の所要" },
];

export const PlanNav = ({ current }: { current: string }) => (
  <SubNav label="生産計画の画面" current={current} items={ITEMS} />
);
