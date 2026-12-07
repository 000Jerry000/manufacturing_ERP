import { Ban, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { DocumentTotals } from "@/components/common/document-totals";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { PdfLink } from "@/components/common/pdf-link";
import { Quantity } from "@/components/common/quantity";
import { Button } from "@/components/ui/button";
import { cancelInvoiceAction } from "@/features/invoices/actions";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status";
import { getInvoice } from "@/features/invoices/queries";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/schema";
import { SALE_TYPE_LABELS } from "@/features/sales/schema";
import { formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { summarizeTax, taxRateLabel } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "請求の詳細" };

export default async function InvoiceDetailPage({ params }: PageProps<"/invoices/[id]">) {
  const { permissions } = await requirePermission("invoices.view");
  const invoice = await findByRouteId(params, getInvoice);
  const { customer } = invoice;
  const outstanding = invoice.totalAmount.sub(invoice.paidAmount);
  const isOpen = !invoice.cancelledAt && outstanding.gt(0);
  const lines = invoice.sales.flatMap(({ sale }) => sale.lines.map((line) => ({ ...line, sale })));
  const allocations = invoice.allocations.filter((row) => !row.payment.cancelledAt);

  return (
    <>
      <PageHeader
        title={invoice.number}
        description={`${customer.name} ${formatDate(invoice.closingDate)}締め`}
        badge={<InvoiceStatusBadge invoice={invoice} />}
        trail={[{ label: "請求・入金" }, { label: "請求", href: "/invoices" }]}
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
                    "売掛金から除き、含まれている売上を未請求に戻します。締め処理をもう一度行うと、新しい番号で作り直せます。",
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
      <div className="grid items-start gap-5 xl:grid-cols-2">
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
                {customer.name}
              </RelatedLink>,
            ],
            ["締日", formatDate(invoice.closingDate)],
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
            ["前回までの未入金", `${formatYen(invoice.carriedOver)}(請求を作成した時点)`],
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title={`売上の明細(${lines.length}行)`}
        rows={lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        footer={<DocumentTotals tax={summarizeTax(lines, invoice.taxRounding)} colSpan={8} />}
        columns={[
          { label: "計上日", value: ({ sale }) => formatDate(sale.salesDate) },
          {
            label: "売上番号",
            value: ({ sale }) => (
              <RelatedLink href={`/sales/${sale.id}`} allowed={permissions.has("sales.view")}>
                {sale.number}
              </RelatedLink>
            ),
          },
          {
            label: "出荷番号",
            value: ({ sale }) => (
              <RelatedLink href={`/shipments/${sale.shipment.id}`} allowed={permissions.has("shipments.view")}>
                {sale.shipment.number}
              </RelatedLink>
            ),
          },
          {
            label: "品名",
            value: ({ sale, name }) => (sale.type === "RETURN" ? `${SALE_TYPE_LABELS.RETURN}: ${name}` : name),
          },
          { label: "数量", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          { label: "単価", align: "right", value: (line) => formatDecimal(line.unitPrice) },
          { label: "税率", align: "right", value: (line) => taxRateLabel(line.taxRate) },
          { label: "金額(税抜)", align: "right", value: (line) => formatYen(line.amount) },
        ]}
      />
      <TableCard
        className="mt-5"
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
    </>
  );
}
