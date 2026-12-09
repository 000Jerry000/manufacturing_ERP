import { FileCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { UnitPrice } from "@/components/common/unit-price";
import { Button } from "@/components/ui/button";
import { saleTypeLabel } from "@/features/sales/columns";
import { GrossMargin } from "@/features/sales/gross-margin";
import { getSale, saleStatusOf } from "@/features/sales/queries";
import { SaleActions } from "@/features/sales/sale-actions";
import { SaleStatusBadge } from "@/features/sales/sale-status";
import { SALE_TYPE_LABELS } from "@/features/sales/schema";
import { formatDate, formatDateTime, formatYen } from "@/lib/format";
import { sum, taxRateLabel, toDecimal } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "売上の詳細" };

export default async function SaleDetailPage({ params }: PageProps<"/sales/[id]">) {
  const { permissions } = await requirePermission("sales.view");
  const sale = await findByRouteId(params, getSale);
  const showCost = permissions.has("costs.view");
  const invoice = sale.invoices[0]?.invoice;
  const related = sale.reverses ?? sale.reversedBy;
  const adjustments = sale.adjustments.filter((row) => !row.reversesId);
  const adjusted = sum(adjustments.filter((row) => !row.reversedBy).map((row) => row.amount));

  return (
    <>
      <PageHeader
        title={sale.number}
        description={`${saleTypeLabel(sale)}: ${sale.customer.name}`}
        badge={<SaleStatusBadge sale={sale} />}
        trail={[{ label: "売上", href: "/sales" }]}
        actions={
          <>
            {permissions.has("sales.edit") && <SaleActions sale={sale} />}
            {sale.type === "SALE" && saleStatusOf(sale) === "UNBILLED" && permissions.has("invoices.edit") && (
              <Button asChild>
                <Link href={`/invoices/individual?customer=${sale.customerId}&sale=${sale.id}`}>
                  <FileCheck />
                  都度請求
                </Link>
              </Button>
            )}
          </>
        }
      />
      {related && (
        <Notice>
          {sale.reverses ? "この記録は、次の記録を打ち消したものです: " : "この記録は、次の記録で打ち消されています: "}
          <PrimaryLink href={`/sales/${related.id}`}>{related.number}</PrimaryLink>
        </Notice>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <DetailCard
          title="売上の内容"
          items={[
            [
              "得意先",
              <RelatedLink
                key="customer"
                href={`/customers/${sale.customerId}`}
                allowed={permissions.has("customers.view")}
              >
                {sale.customer.name}
              </RelatedLink>,
            ],
            ["計上日", formatDate(sale.salesDate)],
            ...(sale.reason ? ([["理由", sale.reason]] as const) : []),
            ["営業担当", sale.salesOrder.salesRep?.name],
            ["登録者", `${sale.createdBy?.name ?? "システム"}(${formatDateTime(sale.createdAt)})`],
          ]}
        />
        <DetailCard
          title="関連する伝票"
          items={[
            ...(sale.original
              ? ([
                  [
                    "元の売上",
                    <PrimaryLink key="original" href={`/sales/${sale.original.id}`}>
                      {sale.original.number}
                    </PrimaryLink>,
                  ],
                ] as const)
              : []),
            [
              "受注",
              <RelatedLink
                key="order"
                href={`/sales-orders/${sale.salesOrder.id}`}
                allowed={permissions.has("salesOrders.view")}
              >
                {sale.salesOrder.number} {sale.salesOrder.subject}
              </RelatedLink>,
            ],
            [
              "出荷",
              sale.shipment ? (
                <RelatedLink
                  key="shipment"
                  href={`/shipments/${sale.shipment.id}`}
                  allowed={permissions.has("shipments.view")}
                >
                  {sale.shipment.number}
                </RelatedLink>
              ) : (
                "出荷によらない売上(追加請求)"
              ),
            ],
            [
              "請求",
              invoice && (
                <RelatedLink href={`/invoices/${invoice.id}`} allowed={permissions.has("invoices.view")}>
                  {invoice.number}
                </RelatedLink>
              ),
            ],
          ]}
        />
      </div>
      <TableCard
        className="mt-4"
        title={`明細(${sale.lines.length}行)`}
        aside={
          <span className="text-sm text-muted-foreground">
            合計(税抜) <strong className="text-base text-foreground tabular-nums">{formatYen(sale.amount)}</strong>
            {showCost && (
              <>
                {" / "}粗利 <GrossMargin amount={sale.amount} cost={sale.cost} />
              </>
            )}
          </span>
        }
        rows={sale.lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        columns={[
          { label: "行", align: "index", value: (line) => line.lineNumber },
          {
            label: "品名",
            value: (line) =>
              line.item ? (
                <RelatedLink href={`/products/${line.item.id}`} allowed={permissions.has("products.view")}>
                  <span className="mr-2 tabular-nums">{line.item.code}</span>
                  {line.name}
                </RelatedLink>
              ) : (
                line.name
              ),
          },
          { label: "図番・仕様", value: (line) => line.specification || "–" },
          { label: "数量", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          { label: "単価", align: "right", value: (line) => <UnitPrice line={line} /> },
          { label: "税率", align: "right", value: (line) => taxRateLabel(line.taxRate) },
          { label: "金額(税抜)", align: "right", value: (line) => formatYen(line.amount) },
          showCost && { label: "原価", align: "right", value: (line) => formatYen(line.cost) },
        ]}
      />
      {adjustments.length > 0 && (
        <TableCard
          className="mt-4"
          title={`返品と値引(${adjustments.length}件)`}
          aside={
            <span className="text-sm text-muted-foreground">
              差し引いた後の売上{" "}
              <strong className="text-base text-foreground tabular-nums">
                {formatYen(toDecimal(sale.amount).add(adjusted))}
              </strong>
            </span>
          }
          rows={adjustments}
          rowKey={(row) => row.id}
          empty="返品と値引はありません。"
          columns={[
            { label: "番号", value: (row) => <PrimaryLink href={`/sales/${row.id}`}>{row.number}</PrimaryLink> },
            { label: "計上日", value: (row) => formatDate(row.salesDate) },
            { label: "種類", value: (row) => SALE_TYPE_LABELS[row.type] },
            { label: "理由", className: "max-w-96 truncate", value: (row) => row.reason },
            { label: "金額(税抜)", align: "right", value: (row) => formatYen(row.amount) },
            { label: "状態", value: (row) => (row.reversedBy ? <StatusBadge tone="danger">取消</StatusBadge> : "有効") },
          ]}
        />
      )}
    </>
  );
}
