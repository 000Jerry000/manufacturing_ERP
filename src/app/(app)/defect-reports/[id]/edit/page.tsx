import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { listDefectOptions } from "@/features/categories/queries";
import { DefectReportForm } from "@/features/defect-reports/defect-report-form";
import { defectReportFormValues } from "@/features/defect-reports/form-values";
import { getDefectReport } from "@/features/defect-reports/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "不適合の編集" };

export default async function EditDefectReportPage({ params }: PageProps<"/defect-reports/[id]/edit">) {
  await requirePermission("inspections.edit");
  const report = await findByRouteId(params, getDefectReport);
  const path = `/defect-reports/${report.id}`;
  if (report.status === "CLOSED" || report.status === "CANCELLED") redirect(path);
  const categories = await listDefectOptions([report.defectCategoryId]);

  return (
    <>
      <PageHeader
        title="不適合の編集"
        trail={[
          { label: "品質管理" },
          { label: "不適合と対策", href: "/defect-reports" },
          { label: report.number, href: path },
        ]}
      />
      <DefectReportForm
        editing={{ id: report.id, version: report.version }}
        defaultValues={defectReportFormValues(report)}
        item={report.item}
        reporter={report.reporter}
        customer={report.customer}
        supplier={report.supplier}
        categories={categories.map((row) => ({ value: row.id, label: row.name }))}
        cancelHref={path}
      />
    </>
  );
}
