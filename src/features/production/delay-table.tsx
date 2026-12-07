import type { ReactNode } from "react";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import type { DelayedOrder } from "@/features/production/delay-queries";
import { DelayBadge, PriorityBadge, ProductionStatusBadge } from "@/features/production/production-status";
import { formatDate } from "@/lib/format";

type DelayTableProps = {
  title: string;
  rows: DelayedOrder[];
  canViewSalesOrders: boolean;
  aside?: ReactNode;
  className?: string;
};

const toSlash = (isoDate: string) => isoDate.replaceAll("-", "/");

/** 遅れている生産と、その原因。製造指示の画面から対応する */
export function DelayTable({ title, rows, canViewSalesOrders, aside, className }: DelayTableProps) {
  return (
    <TableCard
      className={className}
      title={title}
      aside={aside}
      rows={rows}
      rowKey={(row) => row.id}
      empty="遅れている生産も、遅れる見込みの生産もありません。"
      columns={[
        {
          label: "製造番号",
          value: (row) => (
            <span className="inline-flex items-center gap-2">
              <PrimaryLink href={`/production-orders/${row.id}`}>{row.number}</PrimaryLink>
              <PriorityBadge priority={row.priority} />
            </span>
          ),
        },
        {
          label: "製品・得意先",
          value: (row) => (
            <>
              {row.item.name}
              <span className="block text-xs text-muted-foreground">
                {row.salesOrderLine ? (
                  <RelatedLink href={`/sales-orders/${row.salesOrderLine.salesOrder.id}`} allowed={canViewSalesOrders}>
                    {row.salesOrderLine.salesOrder.customer.name}
                  </RelatedLink>
                ) : (
                  "在庫用"
                )}
              </span>
            </>
          ),
        },
        { label: "状態", value: (row) => <ProductionStatusBadge status={row.status} /> },
        { label: "必要日", value: (row) => formatDate(row.dueDate) },
        {
          label: "完了の見込み",
          value: (row) => (
            <span className="inline-flex items-center gap-2">
              {toSlash(row.delay.forecast)}
              <DelayBadge delay={row.delay} />
            </span>
          ),
        },
        { label: "遅れ", align: "right", value: (row) => `${row.delay.days}日` },
        { label: "原因", className: "min-w-64 whitespace-normal", value: (row) => row.delay.cause },
      ]}
    />
  );
}
