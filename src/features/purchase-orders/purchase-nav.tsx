import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/purchase-orders", label: "発注一覧" },
  { href: "/purchase-orders/subcontract", label: "外注の手配" },
];

export const PurchaseNav = ({ current }: { current: string }) => (
  <SubNav label="発注の画面" current={current} items={ITEMS} />
);
