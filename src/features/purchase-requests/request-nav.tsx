import { SubNav } from "@/components/common/sub-nav";
import { countWaitingLines } from "@/features/purchase-requests/queries";

/** 購買依頼の画面を切り替えるタブ。発注を待つ明細の数を添える */
export async function RequestNav({ current }: { current: string }) {
  const waiting = await countWaitingLines();
  return (
    <SubNav
      label="購買依頼の画面"
      current={current}
      items={[
        { href: "/purchase-requests", label: "依頼一覧" },
        { href: "/purchase-requests/suggestions", label: "手配の提案" },
        { href: "/purchase-requests/waiting", label: waiting > 0 ? `発注待ち(${waiting})` : "発注待ち" },
      ]}
    />
  );
}
