import { Ban, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { documentTotals } from "@/components/common/document-totals";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { PdfLink } from "@/components/common/pdf-link";
import { Quantity } from "@/components/common/quantity";
import { UnitPrice } from "@/components/common/unit-price";
import { Button } from "@/components/ui/button";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { cancelInvoiceAction } from "@/features/invoices/actions";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status";
import { closingBalanceOf, getInvoice, invoiceTaxOf } from "@/features/invoices/queries";
import { billingLabel } from "@/features/invoices/schema";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/schema";
import { SALE_TYPE_LABELS } from "@/features/sales/schema";
import { formatDate, formatDateTime, formatYen } from "@/lib/format";
import { taxRateLabel } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "請求の詳細" };

export default async function InvoiceDetailPage({ params }: PageProps<"/invoices/[id]">) {
  const { permissions } = await requirePermission("invoices.view");
  const invoice = await findByRouteId(params, getInvoice);
  const outstanding = invoice.totalAmount.sub(invoice.paidAmount);
  const balance = invoice.billingType === "CLOSING" ? closingBalanceOf(invoice) : null;
  const isOpen = !invoice.cancelledAt && outstanding.gt(0);
  const { lines } = invoice;
  const allocations = invoice.allocations.filter((row) => !row.payment.cancelledAt);

  return (
    <>
      <PageHeader
        title={invoice.number}
        description={`${invoice.customerName} ${billingLabel(invoice)}`}
        badge={<InvoiceStatusBadge invoice={invoice} />}
        trail={[{ label: "請求", href: "/invoices" }]}
        actions={
          <>
            <PdfLink href={`/invoices/${invoice.id}/pdf`}>請求書</PdfLink>
            {!invoice.cancelledAt && allocations.length === 0 && permissions.has("invoices.approve") && (
              <ActionButton
                action={cancelInvoiceAction}
                input={{ id: invoice.id, version: invoice.version }}
                success="請求を取り消しました"
                dialog={{
                  title: "請求を取り消す",
                  description:
                    "売掛金から除き、含まれている売上を未請求に戻します。締め処理か都度請求で、新しい番号で作り直せます。",
                  confirmLabel: "取り消す",
                  destructive: true,
                  fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
                }}
              >
                <Ban />
                請求取消
              </ActionButton>
            )}
            {isOpen && permissions.has("payments.edit") && (
              <Button asChild>
                <Link href={`/payments/new?customer=${invoice.customerId}&invoice=${invoice.id}`}>
                  <Plus />
                  入金を登録
                </Link>
              </Button>
            )}
          </>
        }
      />
      {invoice.cancelledAt && (
        <Notice>
          {formatDateTime(invoice.cancelledAt)}に{invoice.cancelledBy?.name ?? "システム"}が取り消しました。理由:{" "}
          {invoice.cancelReason}
        </Notice>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <DetailCard
          title="請求の内容"
          items={[
            [
              "得意先",
              <RelatedLink
                key="customer"
                href={`/customers/${invoice.customerId}`}
                allowed={permissions.has("customers.view")}
              >
                {invoice.customerName}
              </RelatedLink>,
            ],
            ["請求の種類", billingLabel(invoice)],
            ["請求日", formatDate(invoice.issueDate)],
            ["支払期限", formatDate(invoice.dueDate)],
            ["備考", invoice.notes],
            ["登録者", `${invoice.createdBy?.name ?? "システム"}(${formatDateTime(invoice.createdAt)})`],
          ]}
        />
        <DetailCard
          title="入金の状況"
          aside={
            <PrimaryLink href={`/invoices/receivables/${invoice.customerId}`}>この得意先の売掛金元帳</PrimaryLink>
          }
          items={[
            ["請求額(税込)", formatYen(invoice.totalAmount)],
            ["入金済", formatYen(invoice.paidAmount)],
            ["未入金", invoice.cancelledAt ? "" : <strong key="outstanding">{formatYen(outstanding)}</strong>],
            ...(balance
              ? ([
                  ["前回御請求額", formatYen(balance.previousBilled)],
                  ["御入金額(前回の請求から作成まで)", formatYen(balance.received)],
                  ["繰越金額(作成した時点の未入金)", formatYen(balance.carriedOver)],
                  ["今回御請求額(繰越を含む)", formatYen(balance.billed)],
                ] as const)
              : []),
          ]}
        />
      </div>
      <TableCard
        className="mt-4"
        title={`売上の明細(${lines.length}行)`}
        rows={lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        totals={documentTotals(invoiceTaxOf(invoice))}
        columns={[
          { label: "計上日", value: (line) => formatDate(line.salesDate) },
          {
            label: "売上番号",
            value: ({ saleLine: { sale } }) => (
              <RelatedLink href={`/sales/${sale.id}`} allowed={permissions.has("sales.view")}>
                {sale.number}
              </RelatedLink>
            ),
          },
          {
            label: "出荷番号",
            value: ({ saleLine: { sale }, shipmentNumber }) =>
              sale.shipmentId ? (
                <RelatedLink href={`/shipments/${sale.shipmentId}`} allowed={permissions.has("shipments.view")}>
                  {shipmentNumber}
                </RelatedLink>
              ) : (
                "–"
              ),
          },
          {
            label: "品名",
            value: ({ saleType, name }) => (saleType === "RETURN" ? `${SALE_TYPE_LABELS.RETURN}: ${name}` : name),
          },
          { label: "数量", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          { label: "単価", align: "right", value: (line) => <UnitPrice line={line} /> },
          { label: "税率", align: "right", value: (line) => taxRateLabel(line.taxRate) },
          { label: "金額(税抜)", align: "right", value: (line) => formatYen(line.amount) },
        ]}
      />
      <TableCard
        className="mt-4"
        title={`入金(${allocations.length}件)`}
        rows={allocations}
        rowKey={(row) => row.id}
        empty="この請求への入金はありません。"
        columns={[
          {
            label: "入金番号",
            value: ({ payment }) => (
              <RelatedLink href={`/payments/${payment.id}`} allowed={permissions.has("payments.view")}>
                {payment.number}
              </RelatedLink>
            ),
          },
          { label: "入金日", value: ({ payment }) => formatDate(payment.receivedOn) },
          { label: "入金方法", value: ({ payment }) => PAYMENT_METHOD_LABELS[payment.method] },
          { label: "この請求に充てた金額", align: "right", value: (row) => formatYen(row.amount) },
        ]}
      />
      <DocumentHistory targets={[{ entityType: "invoice", ids: [invoice.id] }]} />
    </>
  );
}
