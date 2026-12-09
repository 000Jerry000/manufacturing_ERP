import { listUsersForExport } from "@/features/users/queries";
import { userListSchema } from "@/features/users/schema";
import { formatDateTime } from "@/lib/format";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("users.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "user",
    title: "利用者一覧",
    rows: await listUsersForExport(userListSchema.parse(searchParamsOf(request))),
    columns: [
      ["氏名", (row) => row.name],
      ["フリガナ", (row) => row.nameKana],
      ["ログインID", (row) => row.email],
      ["社員番号", (row) => row.employee?.code ?? ""],
      ["ロール", (row) => row.roles.map(({ role }) => role.name).join("、")],
      ["状態", (row) => (row.isActive ? "利用中" : "利用停止")],
      ["最終ログイン", (row) => (row.lastLoginAt ? formatDateTime(row.lastLoginAt) : "")],
      ["登録日時", (row) => formatDateTime(row.createdAt)],
    ],
  }),
);
