import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { getSalesCustomerOption, getSalesRepOf } from "@/features/lookup/queries";
import { getQuotation } from "@/features/quotations/queries";
import { OFFERED_QUOTATION_STATUSES, quotationStatusOf } from "@/features/quotations/schema";
import { salesOrderFormPropsFromQuotation } from "@/features/sales-orders/form-values";
import { SalesOrderForm } from "@/features/sales-orders/sales-order-form";
import { EMPTY_LINE } from "@/lib/document-lines";
import { businessToday, formatDate } from "@/lib/format";
import { type CurrentUser, requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "受注の登録" };

export default async function NewSalesOrderPage({ searchParams }: PageProps<"/sales-orders/new">) {
  const user = await requirePermission("salesOrders.edit");
  const params = await searchParams;
  const quotationId = z.uuid().safeParse(params.quotation);
  const customerId = z.uuid().safeParse(params.customer);

  const quotation =
    quotationId.success && user.permissions.has("quotations.view") ? await getQuotation(quotationId.data) : null;
  if (quotation && !OFFERED_QUOTATION_STATUSES.includes(quotation.status)) {
    redirect(`/quotations/${quotation.id}`);
  }
  const isExpired = quotation && quotationStatusOf(quotation, businessToday()) === "EXPIRED";
  const props = quotation
    ? salesOrderFormPropsFromQuotation(quotation)
    : await emptyFormProps(user, customerId.data);

  return (
    <>
      <PageHeader
        title="受注の登録"
        trail={[{ label: "販売管理" }, { label: "受注", href: "/sales-orders" }]}
      />
      {isExpired && (
        <Notice tone="warning">
          この見積は、有効期限({formatDate(quotation.validUntil)})を過ぎています。期限までに注文を受けていた場合だけ、受注日をその日に変えて登録できます。
        </Notice>
      )}
      {quotation?.lines.some((line) => !line.itemId) && (
        <Notice>
          製品マスタにない新規品が含まれています。受注する前に製品を登録し、明細で選択してください。
        </Notice>
      )}
      <SalesOrderForm {...props} />
    </>
  );
}

async function emptyFormProps(user: CurrentUser, customerId?: string) {
  const [customer, me] = await Promise.all([
    customerId ? getSalesCustomerOption(customerId) : null,
    getSalesRepOf(user.id),
  ]);
  const salesRep = customer?.salesRep ?? me;
  return {
    customer,
    salesRep,
    items: [],
    defaultValues: {
      customerId: customer?.id ?? "",
      quotationId: "",
      customerOrderNumber: "",
      salesRepId: salesRep?.id ?? "",
      subject: "",
      orderDate: businessToday(),
      deliveryPlace: customer?.address ?? "",
      notes: "",
      internalNotes: "",
      lines: [{ ...EMPTY_LINE, unit: "個" as const }],
    },
  };
}
