import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { ListTotals } from "@/components/common/list-totals";
import { saleTypeLabel } from "@/features/sales/columns";
import { GrossMargin } from "@/features/sales/gross-margin";
import { listSales } from "@/features/sales/queries";
import { SaleStatusBadge } from "@/features/sales/sale-status";
import { SalesNav } from "@/features/sales/sales-nav";
import { SALE_STATUS, SALE_TYPE_LABELS, saleListSchema } from "@/features/sales/schema";
import { filterOptionsOf, statusFilterOptions } from "@/lib/fields";
import { formatDate, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "売上" };

export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const { permissions } = await requirePermission("sales.view");
  const params = saleListSchema.parse(await searchParams);
  const { total, rows, amount, cost } = await listSales(params);
  const showCost = permissions.has("costs.view");

  return (
    <DataList
      title="売上"
      description="出荷または検収によって計上した売上です。返品と値引、取消はマイナスの記録として残ります。"
      path="/sales"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      empty="条件に一致する売上はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "売上番号・受注番号・出荷番号・得意先・品名" },
        { type: "select", name: "type", label: "種類", options: filterOptionsOf(SALE_TYPE_LABELS) },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(SALE_STATUS) },
        { type: "date", name: "from", label: "計上日(から)" },
        { type: "date", name: "to", label: "計上日(まで)" },
      ]}
      columns={[
        {
          label: "売上番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/sales/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <SaleStatusBadge sale={row} /> },
        { label: "計上日", sortKey: "salesDate", value: (row) => formatDate(row.salesDate) },
        { label: "種類", value: saleTypeLabel },
        { label: "得意先", value: (row) => row.customer.name },
        {
          label: "品名",
          className: "max-w-48 truncate",
          value: (row) => row.lines[0]!.name + (row.lines.length > 1 ? ` ほか${row.lines.length - 1}件` : ""),
        },
        {
          label: "受注番号",
          value: (row) => (
            <RelatedLink href={`/sales-orders/${row.salesOrder.id}`} allowed={permissions.has("salesOrders.view")}>
              {row.salesOrder.number}
            </RelatedLink>
          ),
        },
        { label: "金額(税抜)", sortKey: "amount", align: "right", value: (row) => formatYen(row.amount) },
        showCost && {
          label: "粗利",
          align: "right",
          value: (row) => <GrossMargin amount={row.amount} cost={row.cost} />,
        },
      ]}
      summary={
        <ListTotals
          items={[
            ["売上(税抜)", formatYen(amount)],
            showCost && ["粗利", <GrossMargin key="margin" amount={amount} cost={cost} />],
          ]}
        />
      }
    >
      <SalesNav current="/sales" />
    </DataList>
  );
}
