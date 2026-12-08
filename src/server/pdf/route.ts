import "server-only";
import { z } from "zod";
import type { AuditEntityType } from "@/lib/audit";
import type { Permission } from "@/lib/permissions";
import { writeAudit } from "@/server/audit";
import { authorizedRoute } from "@/server/authorized";
import { db } from "@/server/db";
import { pdfResponse } from "@/server/pdf/render";

type DocumentPdfOptions<Row> = {
  permission: Permission;
  /** 金額を載せる書類など、参照権限だけでは出力を認めない場合の条件 */
  allow?: (permissions: ReadonlySet<Permission>, request: Request) => boolean;
  entityType: AuditEntityType;
  find: (id: string) => Promise<Row | null>;
  render: (
    row: Row,
    request: Request,
    permissions: ReadonlySet<Permission>,
  ) => Promise<{ title: string; document: Parameters<typeof pdfResponse>[1] }>;
};

/** 伝票 1 件を PDF にする Route Handler。権限を確認し、出力したことを監査ログに残す */
export function documentPdfRoute<Row extends { id: string; number: string }>(
  options: DocumentPdfOptions<Row>,
) {
  return authorizedRoute(options.permission, async (context, request, params) => {
    if (options.allow && !options.allow(context.actor.permissions, request)) {
      return new Response("この操作を行う権限がありません", { status: 403 });
    }
    const id = z.uuid().safeParse(params.id);
    const row = id.success ? await options.find(id.data) : null;
    if (!row) return new Response("伝票が見つかりません", { status: 404 });
    const { title, document } = await options.render(row, request, context.actor.permissions);
    const response = await pdfResponse(`${title}_${row.number}`, document);
    await writeAudit(db, context, {
      action: "EXPORT",
      entityType: options.entityType,
      entityId: row.id,
      entityLabel: row.number,
      summary: `${title}「${row.number}」をPDF出力しました`,
    });
    return response;
  });
}
