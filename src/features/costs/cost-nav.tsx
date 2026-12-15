import { SubNav } from "@/components/common/sub-nav";

export const CostNav = ({ current }: { current: string }) => (
  <SubNav
    label="製造原価の画面"
    current={current}
    items={[
      { href: "/costs", label: "指示書ごと" },
      { href: "/costs/products", label: "製品ごと" },
      { href: "/costs/history", label: "確定の記録" },
      { href: "/costs/rates", label: "単価と配賦" },
      { href: "/costs/rates/history", label: "単価の履歴" },
    ]}
  />
);
