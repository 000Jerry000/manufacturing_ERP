import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { ProcessForm } from "@/features/processes/process-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "工程の登録" };

export default async function NewProcessPage() {
  await requirePermission("processes.edit");
  return (
    <>
      <PageHeader
        title="工程の登録"
        trail={[{ label: "工程マスタ", href: "/process-master" }]}
      />
      <ProcessForm
        supplier={null}
        defaultValues={{
          code: "",
          name: "",
          type: "INTERNAL",
          supplierId: "",
          laborRate: "",
          overheadRate: "0",
          quoteRate: "",
          dailyCapacityMinutes: "480",
          sortOrder: "100",
          notes: "",
        }}
      />
    </>
  );
}
