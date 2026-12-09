import { differenceInDays } from "date-fns";
import type { Metadata } from "next";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { AcceptShipmentButton } from "@/features/sales/sale-actions";
import { SalesNav } from "@/features/sales/sales-nav";
import { listWaitingAcceptance } from "@/features/shipments/queries";
import { businessToday, formatDate, formatYen, fromIsoDate } from "@/lib/format";
import { salesAmount, sum } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検収待ち" };

export default async function AcceptancePage() {
  const { permissions } = await requirePermission("sales.view");
  const shipments = (await listWaitingAcceptance()).map((shipment) => ({
    ...shipment,
    amount: sum(shipment.lines.map((line) => salesAmount(line.quantity, line.salesOrderLine))),
  }));
  const today = fromIsoDate(businessToday());

  return (
    <>
      <PageHeader
        title="検収待ち"
        description="検収基準の得意先に出荷し、検収の連絡を待っている分です。検収日を登録すると、売上に計上されます。"
      trail={[{ label: "売上", href: "/sales" }]}
        />
      <SalesNav current="/sales/acceptance" />
      <TableCard
        title={`検収待ち(${shipments.length}件、${formatYen(sum(shipments.map((row) => row.amount)))})`}
        rows={shipments}
        rowKey={(row) => row.id}
        empty="検収を待っている出荷はありません。"
        columns={[
          {
            label: "出荷番号",
            value: (row) =>
              permissions.has("shipments.view") ? (
                <PrimaryLink href={`/shipments/${row.id}`}>{row.number}</PrimaryLink>
              ) : (
                row.number
              ),
          },
          {
            label: "出荷日",
            value: (row) => `${formatDate(row.shippedOn)}(${differenceInDays(today, row.shippedOn)}日経過)`,
          },
          { label: "得意先", value: (row) => row.customer.name },
          {
            label: "受注番号",
            value: (row) => (
              <RelatedLink href={`/sales-orders/${row.salesOrder.id}`} allowed={permissions.has("salesOrders.view")}>
                {row.salesOrder.number}
              </RelatedLink>
            ),
          },
          {
            label: "品名",
            className: "max-w-72 truncate",
            value: (row) =>
              row.lines[0]!.salesOrderLine.name + (row.lines.length > 1 ? ` ほか${row.lines.length - 1}件` : ""),
          },
          { label: "金額(税抜)", align: "right", value: (row) => formatYen(row.amount) },
          permissions.has("sales.edit") && {
            label: "操作",
            align: "action",
            value: (row) => <AcceptShipmentButton shipment={row} size="sm" />,
          },
        ]}
      />
    </>
  );
}
