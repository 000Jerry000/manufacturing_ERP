import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/goods-receipts", label: "入荷一覧" },
  { href: "/goods-receipts/expected", label: "入荷予定" },
];

export const ReceiptNav = ({ current }: { current: string }) => (
  <SubNav label="入荷の画面" current={current} items={ITEMS} />
);
