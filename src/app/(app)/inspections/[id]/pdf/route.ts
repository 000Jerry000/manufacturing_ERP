import { InspectionPdf } from "@/features/inspections/pdf";
import { getInspection } from "@/features/inspections/queries";
import { getCompanySetting } from "@/features/settings/service";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "inspections.view",
  entityType: "inspection",
  // 検査成績書は、承認した最終検査だけ発行する
  find: async (id) => {
    const inspection = await getInspection(id);
    return inspection?.type === "FINAL" && inspection.status === "APPROVED" ? inspection : null;
  },
  render: async (inspection) => ({
    title: "検査成績書",
    document: InspectionPdf({ inspection, companyName: (await getCompanySetting()).name }),
  }),
});
