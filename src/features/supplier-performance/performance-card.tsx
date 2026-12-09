import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { evaluateSuppliers, evaluationStart } from "@/features/supplier-performance/queries";
import { RatingBadge } from "@/features/supplier-performance/rating-badge";
import { EVALUATION_MONTHS } from "@/features/supplier-performance/schema";
import { formatYen } from "@/lib/format";
import { formatPercent } from "@/lib/money";

const MONTHS = "6";

/** 仕入先の詳細画面に置く評価。呼び出し側で purchaseOrders.view を確認すること */
export async function PerformanceCard({ supplierId, showPrice }: { supplierId: string; showPrice: boolean }) {
  const from = evaluationStart(MONTHS);
  const [row] = await evaluateSuppliers(from, supplierId);
  return (
    <DetailCard
      title={`取引の評価(${EVALUATION_MONTHS[MONTHS]})`}
      aside={row?.rating && <RatingBadge rating={row.rating} />}
      items={
        row?.averageDays
          ? [
              ["納期遵守率", `${formatPercent(row.onTimeRate)}(${row.lines}件のうち${row.onTime}件が納期内)`],
              ["不良率", `${formatPercent(row.defectRate)}(不良のあった明細 ${row.defectLines}件)`],
              ["発注から入荷まで", `平均 ${row.averageDays}日`],
              ["納期を過ぎた発注残", `${row.overdue}件`],
              ...(showPrice ? ([["仕入高(税抜)", formatYen(row.amount)]] as const) : []),
              [
                "購買履歴",
                <RelatedLink key="history" href={`/purchase-history?supplier=${supplierId}&from=${from}`} allowed>
                  この期間の入荷と返品
                </RelatedLink>,
              ],
            ]
          : [
              ["入荷", "この期間の入荷はありません。"],
              ["納期を過ぎた発注残", `${row?.overdue ?? 0}件`],
            ]
      }
    />
  );
}
