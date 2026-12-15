import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { ProductionLinks } from "@/features/production/production-links";
import { listShippableLines } from "@/features/shipments/queries";
import { ShipmentNav } from "@/features/shipments/shipment-nav";
import { businessToday, formatDate, toIsoDate } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "出荷予定" };

export default async function WaitingShipmentsPage() {
  const { permissions } = await requirePermission("shipments.view");
  const lines = await listShippableLines();
  const today = businessToday();
  const ready = lines.filter((line) => line.isReady).length;

  return (
    <>
      <PageHeader
        title="出荷予定"
        description="確定した受注のうち、出荷が残っている製品です。納期の早い順に並んでいます。"
      />
      <ShipmentNav current="/shipments/waiting" />
      <TableCard
        title={`出荷予定(${lines.length}件、うち出荷できる ${ready}件)`}
        rows={lines}
        rowKey={(line) => line.id}
        empty="出荷を待っている受注はありません。"
        columns={[
          {
            label: "納期",
            value: (line) => (
              <span className="inline-flex items-center gap-2">
                {formatDate(line.dueDate)}
                {isOverdue(line.dueDate, today) ? (
                  <StatusBadge tone="danger">納期遅れ</StatusBadge>
                ) : (
                  toIsoDate(line.dueDate) === today && <StatusBadge tone="info">本日</StatusBadge>
                )}
              </span>
            ),
          },
          {
            label: "受注番号",
            value: (line) => (
              <RelatedLink href={`/sales-orders/${line.salesOrder.id}`} allowed={permissions.has("salesOrders.view")}>
                {line.salesOrder.number}
              </RelatedLink>
            ),
          },
          { label: "得意先", value: (line) => line.salesOrder.customer.name },
          {
            label: "製品",
            className: "max-w-60 truncate",
            value: (line) => (
              <>
                <span className="mr-2 tabular-nums">{line.item.code}</span>
                {line.name}
              </>
            ),
          },
          {
            label: "受注残",
            align: "right",
            value: (line) => <Quantity value={line.remaining} unit={line.unit} className="font-bold" />,
          },
          {
            label: "出荷できる数",
            align: "right",
            value: (line) => (
              <>
                <Quantity value={line.available} unit={line.unit} />
                {!line.reserved.isZero() && (
                  <span className="block text-xs text-muted-foreground">
                    ほかの受注の分 <Quantity value={line.reserved} unit={line.unit} />
                  </span>
                )}
              </>
            ),
          },
          {
            label: "生産の状況",
            value: (line) =>
              line.fromStock ? (
                "在庫から出荷"
              ) : line.productionOrders.length === 0 ? (
                "未手配"
              ) : (
                <ProductionLinks orders={line.productionOrders} allowed={permissions.has("productionOrders.view")} />
              ),
          },
          permissions.has("shipments.edit") && {
            label: "操作",
            align: "action",
            value: (line) => (
              // 在庫がない受注は目立たせず、一部だけ出荷する場合に使えるようにしておく
              <Button size="sm" variant={line.isReady ? "default" : "outline"} asChild>
                {line.salesOrder.linksInventory ? (
                  <Link
                    href={`/shipments/new?order=${line.salesOrder.id}`}
                    aria-label={`${line.salesOrder.number}の出荷を登録`}
                  >
                    出荷
                  </Link>
                ) : (
                  <Link href={`/sales-orders/${line.salesOrder.id}`} aria-label={`${line.salesOrder.number}を開く`}>
                    売上へ
                  </Link>
                )}
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}
