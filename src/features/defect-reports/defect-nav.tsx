import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/defect-reports", label: "不適合の一覧" },
  { href: "/defect-reports/actions", label: "対策の一覧" },
];

export const DefectNav = ({ current }: { current: string }) => (
  <SubNav label="不適合と対策の画面" current={current} items={ITEMS} />
);
