import "server-only";
import { getCompanySetting } from "@/features/settings/service";
import type { AuditEntityType, Column } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { businessToday, formatCount, formatDateTime } from "@/lib/format";
import { searchParamsOf } from "@/lib/list-params";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { listConditions } from "@/server/export/conditions";
import { type ExportDocument, prepareTable } from "@/server/export/document";
import { toExcel } from "@/server/export/excel";
import { fileResponse } from "@/server/export/file-response";
import { renderTablePdf } from "@/server/export/render-table-pdf";
import { pdfFileResponse } from "@/server/pdf/render";

const FORMATS = { csv: "CSV", xlsx: "Excel", pdf: "PDF" } as const;
type ExportFormat = keyof typeof FORMATS;

/** PDF は 1 行ずつ組版するため、行数を制限する。超える場合は CSV か Excel を使ってもらう */
export const PDF_ROW_LIMIT = 1_000;

const EXCEL_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function exportFormatOf(request: Request): ExportFormat {
  const value = new URL(request.url).searchParams.get("format");
  return value === "xlsx" || value === "pdf" ? value : "csv";
}

type ExportOptions<Row> = {
  entityType: AuditEntityType;
  /** ファイル名と監査ログに使う名称(得意先一覧など) */
  title: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  /** 合計の行。表だけを読み込む用途の CSV には含めない */
  total?: readonly string[] | null;
  /** 集計した期間など。省略すると、一覧の URL の検索条件から作る */
  conditions?: readonly string[];
};

/**
 * 一覧で選んだ行だけを出力するときの、行のキー。一覧画面の rowKey と同じ値にする。
 * 伝票の明細を出力する場合のように、行そのものに ID がなければ省略できない。行を選べない表では null にする。
 */
type RowKey<Row> = Row extends { id: string } | { itemId: string }
  ? { rowKey?: ((row: Row) => string) | null }
  : { rowKey: ((row: Row) => string) | null };

/** ほとんどの一覧は、伝票かマスタの ID で行を見分ける */
function defaultRowKey(row: unknown): string {
  const { id, itemId } = row as { id?: string; itemId?: string };
  return id ?? itemId ?? "";
}

/** 一覧で選んだ行のキー。選ばずに、すべての行を出力するときは null */
export function selectedKeysOf(request: Request): ReadonlySet<string> | null {
  const ids = new URL(request.url).searchParams.get("ids");
  return ids === null ? null : new Set(ids.split(","));
}

/**
 * 一覧を CSV、Excel(?format=xlsx)、PDF(?format=pdf)で出力し、誰が何件出力したかを監査ログに残す。
 * 絞り込み条件は一覧画面と同じ URL パラメーターで受け取る。
 */
export async function exportTable<Row>(
  context: ServiceContext,
  request: Request,
  options: ExportOptions<Row> & RowKey<Row>,
): Promise<Response> {
  const { entityType, title, columns, rows: allRows, total, conditions } = options;
  const { rowKey = defaultRowKey } = options as { rowKey?: ((row: Row) => string) | null };
  const format = exportFormatOf(request);
  const params = searchParamsOf(request) as Record<string, string>;
  const selected = rowKey && selectedKeysOf(request);
  const rows = selected ? allRows.filter((row) => selected.has(rowKey!(row))) : allRows;
  if (format !== "csv") {
    return exportDocument(context, format, entityType, {
      title: title.replaceAll("_", " "),
      conditions: [
        ...(conditions ?? listConditions(params)),
        ...(selected ? [`選択した${formatCount(rows.length)}件`] : []),
      ],
      tables: [prepareTable({ title, columns, rows, total: selected ? null : total })],
    });
  }
  await auditExport(context, entityType, title, format, rows.length);
  return fileResponse(
    `${title}_${businessToday()}.csv`,
    "text/csv; charset=utf-8",
    toCsv(
      columns.map(([label]) => label),
      rows.map((row) => columns.map(([, value]) => value(row))),
    ),
  );
}

/** 複数の表と主な数字をまとめた帳票を、Excel か PDF で出力する */
export async function exportDocument(
  context: ServiceContext,
  format: Exclude<ExportFormat, "csv">,
  entityType: AuditEntityType,
  document: ExportDocument,
): Promise<Response> {
  const count = document.tables.reduce((total, table) => total + table.rows.length, 0);
  if (format === "pdf" && count > PDF_ROW_LIMIT) {
    throw new BusinessError(
      `PDFに出力できるのは${formatCount(PDF_ROW_LIMIT)}行までです(今回は${formatCount(count)}行)。検索条件で絞り込むか、CSVかExcelで出力してください。`,
    );
  }
  const company = await getCompanySetting();
  const issuedAt = formatDateTime(new Date());
  const fileName = `${document.title.replaceAll(" ", "_")}_${businessToday()}`;
  const response =
    format === "pdf"
      ? pdfFileResponse(fileName, await renderTablePdf({ document, company, issuedAt }))
      : fileResponse(`${fileName}.xlsx`, EXCEL_TYPE, await toExcel(document, { companyName: company.name, issuedAt }));
  await auditExport(context, entityType, document.title, format, count);
  return response;
}

function auditExport(
  context: ServiceContext,
  entityType: AuditEntityType,
  title: string,
  format: ExportFormat,
  count: number,
) {
  return writeAudit(db, context, {
    action: "EXPORT",
    entityType,
    entityLabel: title,
    summary: `${title}を${FORMATS[format]}出力しました(${formatCount(count)}件)`,
  });
}
