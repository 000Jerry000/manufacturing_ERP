import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { listDefectOptions } from "@/features/categories/queries";
import { DefectReportForm } from "@/features/defect-reports/defect-report-form";
import { newDefectReport } from "@/features/defect-reports/form-values";
import { getOwnEmployee } from "@/features/work-logs/queries";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "不適合の報告" };

const querySchema = z.object({
  inspection: z.uuid().optional().catch(undefined),
  workLog: z.uuid().optional().catch(undefined),
});

export default async function NewDefectReportPage({ searchParams }: PageProps<"/defect-reports/new">) {
  const user = await requirePermission("inspections.edit");
  const { values, item, reporter, description, cancelHref } = await newDefectReport(
    querySchema.parse(await searchParams),
    await getOwnEmployee(user.id),
  );
  const categories = await listDefectOptions(values.defectCategoryId ? [values.defectCategoryId] : []);

  return (
    <>
      <PageHeader
        title="不適合の報告"
        description={description}
        trail={[{ label: "品質管理" }, { label: "不適合と対策", href: "/defect-reports" }]}
      />
      <DefectReportForm
        defaultValues={values}
        item={item}
        reporter={reporter}
        categories={categories.map((row) => ({ value: row.id, label: row.name }))}
        cancelHref={cancelHref}
      />
    </>
  );
}
