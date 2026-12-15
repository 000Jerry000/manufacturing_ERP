import { addDays } from "date-fns";
import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { listProcessOptions } from "@/features/process-steps/queries";
import { QuotationForm } from "@/features/quotations/quotation-form";
import { getSalesCustomerOption, getSalesRepOf } from "@/features/lookup/queries";
import { getSystemSetting } from "@/features/settings/service";
import { EMPTY_LINE, emptyCalculatedLine } from "@/lib/document-lines";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "見積の作成" };

export default async function NewQuotationPage({ searchParams }: PageProps<"/quotations/new">) {
  const user = await requirePermission("quotations.edit");
  // 得意先の詳細画面から来た場合は、その得意先を選んだ状態にする
  const customerId = z.uuid().safeParse((await searchParams).customer);
  const [customer, me, setting, processes] = await Promise.all([
    customerId.success ? getSalesCustomerOption(customerId.data) : null,
    getSalesRepOf(user.id),
    getSystemSetting(),
    listProcessOptions(),
  ]);
  const salesRep = customer?.salesRep ?? me;
  const today = businessToday();
  return (
    <>
      <PageHeader
        title="見積の作成"
        trail={[{ label: "見積", href: "/quotations" }]}
      />
      <QuotationForm
        customer={customer}
        salesRep={salesRep}
        items={[]}
        processes={processes}
        profitRate={setting.quotationProfitRate}
        isProcessBased={setting.usesFlowMenu}
        defaultValues={{
          customerId: customer?.id ?? "",
          salesRepId: salesRep?.id ?? "",
          subject: "",
          inquiryDate: "",
          inquiryNotes: "",
          issueDate: today,
          validUntil: toIsoDate(addDays(fromIsoDate(today), setting.quotationValidDays)),
          deliveryTerms: "",
          deliveryPlace: customer?.address ?? "",
          paymentTerms: customer?.paymentTerms ?? "",
          notes: "",
          internalNotes: "",
          lines: [
            {
              ...(setting.usesFlowMenu ? emptyCalculatedLine(setting.quotationProfitRate) : EMPTY_LINE),
              unit: "個",
            },
          ],
        }}
      />
    </>
  );
}
