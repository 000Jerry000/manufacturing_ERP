import { RelatedLink } from "@/components/common/detail-card";
import { ProductionStatusBadge } from "@/features/production/production-status";
import type { ProductionOrderStatus } from "@/generated/prisma/enums";

type ProductionLinksProps = {
  orders: { id: string; number: string; status: ProductionOrderStatus }[];
  /** 製造指示を参照する権限 */
  allowed: boolean;
};

/** 受注の明細のために手配した、製造指示と状態 */
export function ProductionLinks({ orders, allowed }: ProductionLinksProps) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {orders.map((order) => (
        <span key={order.id} className="inline-flex items-center gap-1.5">
          <RelatedLink href={`/production-orders/${order.id}`} allowed={allowed}>
            {order.number}
          </RelatedLink>
          <ProductionStatusBadge status={order.status} />
        </span>
      ))}
    </span>
  );
}
