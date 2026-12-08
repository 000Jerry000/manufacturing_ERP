import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { findStandardItem, listStandardProcesses } from "@/features/inspection-standards/queries";
import { EMPTY_STANDARD_ITEM } from "@/features/inspection-standards/schema";
import { StandardForm } from "@/features/inspection-standards/standard-form";
import { NOT_SELECTED } from "@/lib/fields";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査基準の登録" };

const querySchema = z.object({
  item: z.uuid().optional().catch(undefined),
  type: z.enum(["RECEIVING", "IN_PROCESS", "FINAL"]).optional().catch(undefined),
  process: z.uuid().optional().catch(undefined),
});

/** item と type を付けて開くと、対象を選んだ状態にする(検査の画面からの移動で使う) */
export default async function NewInspectionStandardPage({ searchParams }: PageProps<"/inspection-standards/new">) {
  await requirePermission("inspections.edit");
  const query = querySchema.parse(await searchParams);
  const [item, processes] = await Promise.all([
    query.item ? findStandardItem(query.item) : null,
    listStandardProcesses(),
  ]);
  const type = item?.type === "MATERIAL" ? "RECEIVING" : query.type === "IN_PROCESS" ? "IN_PROCESS" : "FINAL";

  return (
    <>
      <PageHeader
        title="検査基準の登録"
        trail={[{ label: "品質管理" }, { label: "検査基準", href: "/inspection-standards" }]}
      />
      <StandardForm
        item={item}
        processes={processes.map((row) => ({ value: row.id, label: row.name }))}
        cancelHref="/inspection-standards"
        defaultValues={{
          itemId: item?.id ?? "",
          type,
          processId: processes.some((row) => row.id === query.process) ? query.process! : NOT_SELECTED,
          sampling: "ALL",
          sampleSize: "",
          allowedDefectRate: "0",
          notes: "",
          items: [{ ...EMPTY_STANDARD_ITEM }],
        }}
      />
    </>
  );
}
