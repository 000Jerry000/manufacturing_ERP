import { SubNav } from "@/components/common/sub-nav";

export const WorkLogNav = ({ current }: { current: string }) => (
  <SubNav
    label="作業実績の画面"
    current={current}
    items={[
      { href: "/work-logs", label: "実績の一覧" },
      { href: "/work-logs/summary", label: "作業時間の集計" },
    ]}
  />
);
