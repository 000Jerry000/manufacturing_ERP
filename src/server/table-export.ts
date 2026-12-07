import "server-only";
import writeXlsxFile, { type Cell } from "write-excel-file/node";
import type { AuditEntityType, Column } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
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

export function fileResponse(
  fileName: string,
  contentType: string,
  body: BodyInit,
  disposition: "attachment" | "inline" = "attachment",
): Response {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}

/**
 * 一覧を CSV または Excel(?format=xlsx)で出力し、誰が何件出力したかを監査ログに残す。
 * 絞り込み条件は一覧画面と同じ URL パラメーターで受け取る。
 */
export async function exportTable<Row>(
  context: ServiceContext,
  request: Request,
  { entityType, title, columns, rows }: ExportOptions<Row>,
): Promise<Response> {
  const isExcel = new URL(request.url).searchParams.get("format") === "xlsx";
  await writeAudit(db, context, {
    action: "EXPORT",
    entityType,
    summary: `${title}を${isExcel ? "Excel" : "CSV"}出力しました(${rows.length}件)`,
  });

  const labels = columns.map(([label]) => label);
  const fileName = `${title}_${businessToday()}`;
  if (!isExcel) {
    return fileResponse(
      `${fileName}.csv`,
      "text/csv; charset=utf-8",
      toCsv(
        labels,
        rows.map((row) => columns.map(([, value]) => value(row))),
      ),
    );
  }

  const header: Cell[] = labels.map((value) => ({
    value,
    fontWeight: "bold",
    backgroundColor: "#E6EBF2",
  }));
  const body: Cell[][] = rows.map((row) =>
    columns.map(([, value, type]): Cell => {
      const text = value(row);
      if (type === "number" && text !== "") {
        return { type: Number, value: Number(text), format: "#,##0.####" };
      }
      return { type: String, value: text };
    }),
  );
  const buffer = await writeXlsxFile([header, ...body], {
    sheet: title.slice(0, 31),
    stickyRowsCount: 1,
    columns: labels.map((label, index) => ({ width: columnWidth(label, body, index) })),
  }).toBuffer();
  return fileResponse(
    `${fileName}.xlsx`,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    new Uint8Array(buffer),
  );
}

/** 全角文字は 2 文字分として、内容に合わせた列幅を求める */
function columnWidth(label: string, rows: Cell[][], index: number): number {
  const widthOf = (text: string) =>
    Array.from(text).reduce((total, char) => total + (/[ -~。-゚]/.test(char) ? 1 : 2), 0);
  const values = rows.slice(0, 200).map((row) => {
    const cell = row[index];
    return cell && typeof cell === "object" && "value" in cell ? String(cell.value ?? "") : "";
  });
  return Math.min(50, Math.max(...[label, ...values].map(widthOf)) + 2);
}
