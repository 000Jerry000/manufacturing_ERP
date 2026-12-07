import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { getSalesCustomerOption, getSalesRepOf } from "@/features/lookup/queries";
import { getQuotation } from "@/features/quotations/queries";
import { salesOrderFormPropsFromQuotation } from "@/features/sales-orders/form-values";
import { SalesOrderForm } from "@/features/sales-orders/sales-order-form";
import { EMPTY_LINE } from "@/lib/document-lines";
import { businessToday, toIsoDate } from "@/lib/format";
import { type CurrentUser, requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "受注の登録" };

export default async function NewSalesOrderPage({ searchParams }: PageProps<"/sales-orders/new">) {
  const user = await requirePermission("salesOrders.edit");
  const params = await searchParams;
  const quotationId = z.uuid().safeParse(params.quotation);
  const customerId = z.uuid().safeParse(params.customer);

  const quotation =
    quotationId.success && user.permissions.has("quotations.view") ? await getQuotation(quotationId.data) : null;
  if (quotation && !["APPROVED", "SUBMITTED"].includes(quotation.status)) {
    redirect(`/quotations/${quotation.id}`);
  }
  const isExpired = quotation && toIsoDate(quotation.validUntil) < businessToday();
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
        <Notice tone="warning">この見積は有効期限を過ぎています。単価や納期を得意先と確認してください。</Notice>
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
