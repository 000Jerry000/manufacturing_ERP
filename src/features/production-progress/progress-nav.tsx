import { SubNav } from "@/components/common/sub-nav";
import { listHref } from "@/components/common/list-controls";

const ITEMS = [
  { href: "/production-progress", label: "概況" },
  { href: "/production-progress/orders", label: "製造指示ごとの進み具合" },
  { href: "/production-progress/board", label: "カンバン" },
  { href: "/production-progress/schedule", label: "予定と実績の日程" },
];

/** 画面を切り替えても、選んだ部署を引き継ぐ */
export function ProgressNav({ current, department }: { current: string; department: string }) {
  const hrefOf = (path: string) => (department === "ALL" ? path : listHref(path, { department }));
  return (
    <SubNav
      label="生産進捗の画面"
      current={hrefOf(current)}
      items={ITEMS.map((item) => ({ ...item, href: hrefOf(item.href) }))}
    />
  );
}
