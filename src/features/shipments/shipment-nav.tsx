import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/shipments", label: "出荷一覧" },
  { href: "/shipments/waiting", label: "出荷予定" },
];

export const ShipmentNav = ({ current }: { current: string }) => <SubNav label="出荷の画面" current={current} items={ITEMS} />;
