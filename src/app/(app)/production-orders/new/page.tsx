import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { listDepartments } from "@/features/departments/service";
import { listProcessOptions } from "@/features/process-steps/queries";
import { EMPTY_STEP } from "@/features/process-steps/schema";
import { InstructionForm } from "@/features/production/instruction-form";
import { getInstructionLine, instructionDefaults, instructionReferences } from "@/features/production/instructions";
import { businessToday, formatDate, formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "指示書の作成" };

export default async function NewInstructionPage({ searchParams }: PageProps<"/production-orders/new">) {
  const user = await requirePermission("productionPlans.edit");
  const lineId = z.uuid().safeParse((await searchParams).line);
  const line = lineId.success ? await getInstructionLine(db, lineId.data) : null;
  if (!line) redirect("/production-plans/orders");

  const defaults = await instructionDefaults(db, line);
  const [processes, departments, references] = await Promise.all([
    listProcessOptions(),
    listDepartments(),
    instructionReferences(db, defaults),
  ]);
  const { salesOrder, quotationLine } = line;
  const isQuoted = (quotationLine?.processes.length ?? 0) > 0;

  return (
    <>
      <PageHeader
        title="指示書の作成"
        description={`受注 ${salesOrder.number}(${salesOrder.customer.name}、納期 ${formatDate(line.dueDate)})。受注数 ${formatDecimal(line.quantity)}${line.unit}のうち、${formatDecimal(line.unplanned)}${line.unit}が未手配です。`}
        trail={[{ label: "指示書", href: "/production-orders" }]}
      />
      {line.unplanned.isZero() && (
        <Notice tone="warning">この明細は、必要な数をすべて手配しています。指示書を追加することはできません。</Notice>
      )}
      <InstructionForm
        defaultValues={{ ...defaults, steps: defaults.steps.length > 0 ? defaults.steps : [EMPTY_STEP] }}
        product={[line.item.code, line.name, line.specification].filter(Boolean).join(" ")}
        unit={line.unit}
        source={
          isQuoted
            ? `見積 ${quotationLine!.quotation.number} で計算した工程を写しています。変える場合だけ直してください。`
            : defaults.steps.length > 0
              ? "製品に登録した工程を写しています。この指示書だけで変える場合は、直してください。"
              : "見積にも製品にも工程がありません。作業の順に入力してください。"
        }
        processes={processes}
        departments={departments}
        {...references}
        canRelease={user.permissions.has("productionOrders.approve")}
        cancelHref={user.permissions.has("salesOrders.view") ? `/sales-orders/${salesOrder.id}` : "/production-orders"}
        today={businessToday()}
      />
    </>
  );
}
