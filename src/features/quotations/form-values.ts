import "server-only";
import { toLineItems, toLineValues } from "@/features/lookup/line-values";
import { toSalesCustomerOption } from "@/features/lookup/options";
import type { QuotationDetail } from "@/features/quotations/queries";
import type { QuotationFormValues } from "@/features/quotations/schema";
import { toIsoDate } from "@/lib/format";

export function quotationFormProps(quotation: QuotationDetail) {
  const defaultValues: QuotationFormValues = {
    customerId: quotation.customerId,
    salesRepId: quotation.salesRepId ?? "",
    subject: quotation.subject,
    inquiryDate: quotation.inquiryDate ? toIsoDate(quotation.inquiryDate) : "",
    inquiryNotes: quotation.inquiryNotes,
    issueDate: toIsoDate(quotation.issueDate),
    validUntil: toIsoDate(quotation.validUntil),
    deliveryTerms: quotation.deliveryTerms,
    deliveryPlace: quotation.deliveryPlace,
    paymentTerms: quotation.paymentTerms,
    notes: quotation.notes,
    internalNotes: quotation.internalNotes,
    lines: quotation.lines.map(toLineValues) as QuotationFormValues["lines"],
  };
  return {
    defaultValues,
    customer: toSalesCustomerOption(quotation.customer),
    salesRep: quotation.salesRep,
    items: toLineItems(quotation.lines),
  };
}
