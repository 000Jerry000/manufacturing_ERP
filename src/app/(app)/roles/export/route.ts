import { PERMISSION_MATRIX_ROWS, listRoles, permissionMatrixColumns } from "@/features/roles/service";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("roles.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "role",
    title: "ロールと権限の一覧",
    columns: permissionMatrixColumns(await listRoles()),
    rows: [...PERMISSION_MATRIX_ROWS],
    rowKey: null,
  }),
);
