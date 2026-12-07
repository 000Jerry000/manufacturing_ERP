import "server-only";
import type { AuditEntityType, Column } from "@/lib/audit";
import { csvResponse, toCsv } from "@/lib/csv";
import { businessToday } from "@/lib/format";
import { writeAudit } from "@/server/audit";
import type { ServiceContext } from "@/server/context";
import { db } from "@/server/db";

type ExportOptions<Row> = {
  entityType: AuditEntityType;
  /** ファイル名と監査ログに使う名称(得意先一覧など) */
  title: string;
  columns: readonly Column<Row>[];
  rows: Row[];
};

/** 一覧の CSV を作り、誰が何件出力したかを監査ログに残す */
export async function exportCsv<Row>(
  context: ServiceContext,
  { entityType, title, columns, rows }: ExportOptions<Row>,
): Promise<Response> {
  await writeAudit(db, context, {
    action: "EXPORT",
    entityType,
    summary: `${title}をCSV出力しました(${rows.length}件)`,
  });
  return csvResponse(
    `${title}_${businessToday()}.csv`,
    toCsv(
      columns.map(([label]) => label),
      rows.map((row) => columns.map(([, value]) => value(row))),
    ),
  );
}
