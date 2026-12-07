import { Ban, Link2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { billingLabel } from "@/features/invoices/schema";
import { cancelPaymentAction } from "@/features/payments/actions";
import { PaymentStatusBadge } from "@/features/payments/payment-status";
import { getPayment, listOpenInvoices, paymentStatusOf, unappliedOf } from "@/features/payments/queries";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/schema";
import { formatDate, formatDateTime, formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "入金の詳細" };

export default async function PaymentDetailPage({ params }: PageProps<"/payments/[id]">) {
  const { permissions } = await requirePermission("payments.view");
  const payment = await findByRouteId(params, getPayment);
  const canEdit = permissions.has("payments.edit") && !payment.cancelledAt;
  const canAllocate =
    canEdit && paymentStatusOf(payment) === "UNAPPLIED" && (await listOpenInvoices(payment.customerId)).length > 0;

  return (
    <>
      <PageHeader
        title={payment.number}
        description={payment.customer.name}
        badge={<PaymentStatusBadge payment={payment} />}
        trail={[{ label: "請求・入金" }, { label: "入金", href: "/payments" }]}
        actions={
          canEdit && (
            <>
              <ActionButton
                action={cancelPaymentAction}
                input={{ id: payment.id, version: payment.version }}
                success="入金を取り消しました"
                dialog={{
                  title: "入金を取り消す",
                  description: "充てた請求を未入金に戻し、売掛金の残高も元に戻します。",
                  confirmLabel: "取り消す",
                  destructive: true,
                  fields: [{ name: "reason", label: "取消の理由", type: "textarea", required: true }],
                }}
              >
                <Ban />
                入金取消
              </ActionButton>
              {canAllocate && (
                <Button asChild>
                  <Link href={`/payments/${payment.id}/allocate`}>
                    <Link2 />
                    請求に消し込む
                  </Link>
                </Button>
              )}
            </>
          )
        }
      />
      {payment.cancelledAt && (
        <Notice>
          {formatDateTime(payment.cancelledAt)}に{payment.cancelledBy?.name ?? "システム"}が取り消しました。理由:{" "}
          {payment.cancelReason}
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="入金の内容"
          items={[
            [
              "得意先",
              <RelatedLink
                key="customer"
                href={`/customers/${payment.customerId}`}
                allowed={permissions.has("customers.view")}
              >
                {payment.customer.name}
              </RelatedLink>,
            ],
            ["入金日", formatDate(payment.receivedOn)],
            ["入金方法", PAYMENT_METHOD_LABELS[payment.method]],
            ["振込名義", payment.payerName],
            ["備考", payment.notes],
            ["登録者", `${payment.createdBy?.name ?? "システム"}(${formatDateTime(payment.createdAt)})`],
          ]}
        />
        <DetailCard
          title="金額"
          aside={
            <RelatedLink
              href={`/invoices/receivables/${payment.customerId}`}
              allowed={permissions.has("invoices.view")}
            >
              {permissions.has("invoices.view") && "この得意先の売掛金元帳"}
            </RelatedLink>
          }
          items={[
            ["入金額", formatYen(payment.amount)],
            ["振込手数料", formatYen(payment.feeAmount)],
            ["請求に充てた金額", payment.cancelledAt ? "" : formatYen(payment.allocatedAmount)],
            ["未消込", payment.cancelledAt ? "" : <strong key="rest">{formatYen(unappliedOf(payment))}</strong>],
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title={payment.cancelledAt ? "取り消す前に充てていた請求" : `充てた請求(${payment.allocations.length}件)`}
        rows={payment.allocations}
        rowKey={(row) => row.id}
        empty="まだ請求に消し込んでいません。"
        columns={[
          {
            label: "請求番号",
            value: ({ invoice }) => (
              <RelatedLink href={`/invoices/${invoice.id}`} allowed={permissions.has("invoices.view")}>
                {invoice.number}
              </RelatedLink>
            ),
          },
          { label: "請求の種類", value: ({ invoice }) => billingLabel(invoice) },
          { label: "支払期限", value: ({ invoice }) => formatDate(invoice.dueDate) },
          { label: "請求額(税込)", align: "right", value: ({ invoice }) => formatYen(invoice.totalAmount) },
          { label: "充てた金額", align: "right", value: (row) => formatYen(row.amount) },
          {
            label: "消込の登録",
            value: (row) => `${row.createdBy?.name ?? "システム"}(${formatDateTime(row.createdAt)})`,
          },
        ]}
      />
      <DocumentHistory targets={[{ entityType: "payment", ids: [payment.id] }]} />
    </>
  );
}
