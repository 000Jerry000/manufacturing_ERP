import "server-only";
import { toLineItems, toLineValues } from "@/features/lookup/line-values";
import { toSalesCustomerOption } from "@/features/lookup/options";
import type { QuotationDetail } from "@/features/quotations/queries";
import type { SalesOrderDetail } from "@/features/sales-orders/queries";
import type { SalesOrderFormValues } from "@/features/sales-orders/schema";
import { businessToday, toIsoDate } from "@/lib/format";

export function salesOrderFormProps(order: SalesOrderDetail) {
  const defaultValues: SalesOrderFormValues = {
    customerId: order.customerId,
    quotationId: order.quotationId ?? "",
    customerOrderNumber: order.customerOrderNumber,
    salesRepId: order.salesRepId ?? "",
    subject: order.subject,
    orderDate: toIsoDate(order.orderDate),
    deliveryPlace: order.deliveryPlace,
    notes: order.notes,
    internalNotes: order.internalNotes,
    lines: order.lines.map((line) => ({ ...toLineValues(line), quotationLineId: line.quotationLineId ?? "" })) as SalesOrderFormValues["lines"],
  };
  return {
    defaultValues,
    quotationNumber: order.quotation?.number,
    customer: toSalesCustomerOption(order.customer),
    salesRep: order.salesRep,
    items: toLineItems(order.lines),
  };
}

/** 見積の内容を引き継いだ、受注の初期値。納期は登録時に決める。新規品は、製品を選ばなければ、登録と同時に製品にする */
export function salesOrderFormPropsFromQuotation(quotation: QuotationDetail) {
  const defaultValues: SalesOrderFormValues = {
    customerId: quotation.customerId,
    quotationId: quotation.id,
    customerOrderNumber: "",
    salesRepId: quotation.salesRepId ?? "",
    subject: quotation.subject,
    orderDate: businessToday(),
    deliveryPlace: quotation.deliveryPlace || quotation.customer.address,
    notes: "",
    internalNotes: quotation.internalNotes,
    lines: quotation.lines.map((line) => ({ ...toLineValues(line), quotationLineId: line.id })) as SalesOrderFormValues["lines"],
  };
  return {
    defaultValues,
    quotationNumber: quotation.number,
    customer: toSalesCustomerOption(quotation.customer),
    salesRep: quotation.salesRep,
    items: toLineItems(quotation.lines),
  };
}
