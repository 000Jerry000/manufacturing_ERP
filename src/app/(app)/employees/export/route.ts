import { EMPLOYEE_COLUMNS } from "@/features/employees/columns";
import { listEmployeesForExport } from "@/features/employees/queries";
import { employeeListSchema } from "@/features/employees/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportCsv } from "@/server/csv-export";

export const GET = authorizedRoute("employees.view", async (context, request) =>
  exportCsv(context, {
    entityType: "employee",
    title: "社員一覧",
    columns: EMPLOYEE_COLUMNS,
    rows: await listEmployeesForExport(employeeListSchema.parse(searchParamsOf(request))),
  }),
);
