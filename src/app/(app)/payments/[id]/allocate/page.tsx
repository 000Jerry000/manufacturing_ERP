import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { AllocateForm } from "@/features/payments/allocate-form";
import { getPayment, listOpenInvoices, paymentStatusOf, unappliedOf } from "@/features/payments/queries";
import { formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "入金の消込" };

export default async function AllocatePaymentPage({ params }: PageProps<"/payments/[id]/allocate">) {
  await requirePermission("payments.edit");
  const payment = await findByRouteId(params, getPayment);
  const invoices = await listOpenInvoices(payment.customerId);
  if (paymentStatusOf(payment) !== "UNAPPLIED" || invoices.length === 0) redirect(`/payments/${payment.id}`);

  return (
    <>
      <PageHeader
        title="入金の消込"
        description={`${payment.number} ${payment.customer.name}(未消込 ${formatYen(unappliedOf(payment))})`}
        trail={[
          { label: "請求・入金" },
          { label: "入金", href: "/payments" },
          { label: payment.number, href: `/payments/${payment.id}` },
        ]}
      />
      <AllocateForm
        id={payment.id}
        version={payment.version}
        unapplied={unappliedOf(payment).toString()}
        invoices={invoices}
      />
    </>
  );
}
