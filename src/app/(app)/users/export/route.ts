import { listUsersForExport } from "@/features/users/queries";
import { userListSchema } from "@/features/users/schema";
import { csvResponse, toCsv } from "@/lib/csv";
import { businessToday, formatDateTime } from "@/lib/format";
import { searchParamsOf } from "@/lib/list-params";
import { writeAudit } from "@/server/audit";
import { authorizedRoute } from "@/server/authorized";
import { db } from "@/server/db";

export const GET = authorizedRoute("users.view", async (context, request) => {
  const rows = await listUsersForExport(userListSchema.parse(searchParamsOf(request)));
  await writeAudit(db, context, {
    action: "EXPORT",
    entityType: "user",
    summary: `利用者一覧をCSV出力しました(${rows.length}件)`,
  });
  return csvResponse(
    `利用者一覧_${businessToday()}.csv`,
    toCsv(
      ["氏名", "フリガナ", "ログインID", "ロール", "状態", "最終ログイン", "登録日時"],
      rows.map((row) => [
        row.name,
        row.nameKana,
        row.email,
        row.roles.map(({ role }) => role.name).join("、"),
        row.isActive ? "利用中" : "利用停止",
        row.lastLoginAt && formatDateTime(row.lastLoginAt),
        formatDateTime(row.createdAt),
      ]),
    ),
  );
});
