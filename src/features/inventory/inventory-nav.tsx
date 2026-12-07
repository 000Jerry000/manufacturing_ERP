import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/inventory", label: "在庫一覧" },
  { href: "/inventory/movements", label: "入出庫の履歴" },
  { href: "/inventory/warehouses", label: "倉庫" },
];

export const InventoryNav = ({ current }: { current: string }) => (
  <SubNav label="在庫の画面" current={current} items={ITEMS} />
);
