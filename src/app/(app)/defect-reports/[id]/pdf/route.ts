import { DefectReportPdf } from "@/features/defect-reports/pdf";
import { getDefectReport } from "@/features/defect-reports/queries";
import { getCompanySetting } from "@/features/settings/service";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "inspections.view",
  entityType: "defectReport",
  find: async (id) => {
    const report = await getDefectReport(id);
    return report && report.status !== "CANCELLED" ? report : null;
  },
  render: async (report) => ({
    title: "不適合・是正処置報告書",
    document: DefectReportPdf({ report, companyName: (await getCompanySetting()).name }),
  }),
});
