import { DEPARTMENT_COLUMNS, listDepartmentUsage } from "@/features/departments/queries";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("employees.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "department",
    title: "部署一覧",
    columns: DEPARTMENT_COLUMNS,
    rows: await listDepartmentUsage(),
  }),
);
