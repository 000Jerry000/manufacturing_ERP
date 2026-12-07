import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { PaymentForm } from "@/features/payments/payment-form";
import { listOpenInvoices } from "@/features/payments/queries";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "入金の登録" };

const paramsSchema = z.object({ customer: z.uuid().nullable().catch(null), invoice: z.uuid().nullable().catch(null) });

export default async function NewPaymentPage({ searchParams }: PageProps<"/payments/new">) {
  await requirePermission("payments.edit");
  const params = paramsSchema.parse(await searchParams);
  const customer = params.customer
    ? await db.customer.findUnique({ where: { id: params.customer }, select: { id: true, code: true, name: true } })
    : null;
  const invoices = customer ? await listOpenInvoices(customer.id) : [];
  const target = invoices.find((row) => row.id === params.invoice);

  return (
    <>
      <PageHeader
        title="入金の登録"
        description="入金の内容を登録し、どの請求に充てるかを決めます。"
        trail={[{ label: "請求・入金" }, { label: "入金", href: "/payments" }]}
      />
      <PaymentForm
        key={customer?.id}
        customer={customer}
        invoices={invoices}
        cancelHref={target ? `/invoices/${target.id}` : "/payments"}
        defaultValues={{
          customerId: customer?.id ?? "",
          receivedOn: businessToday(),
          method: "TRANSFER",
          amount: target?.outstanding ?? "",
          feeAmount: "",
          payerName: "",
          notes: "",
          allocations: invoices.map((row) => ({ invoiceId: row.id, amount: row === target ? row.outstanding : "" })),
        }}
      />
    </>
  );
}
