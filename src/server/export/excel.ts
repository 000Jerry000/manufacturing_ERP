import "server-only";
// /node の出力は、ZIP の見出しと目次の内容が食い違い、LibreOffice で開けないため使わない
import writeXlsxFile, { type Cell } from "write-excel-file/universal";
import { fromIsoDate } from "@/lib/format";
import { type ExportDocument, type PreparedColumn, type PreparedTable, excelFormat } from "@/server/export/document";

const HEADER_COLOR = "#E6EBF2";
const TOTAL_COLOR = "#F3F5F9";
const MAX_WIDTH = 50;

type Issue = { companyName: string; issuedAt: string };

function cellOf(column: PreparedColumn, value: string): Cell {
  if (value === "") return null;
  if (column.kind === "date") {
    return { type: Date, value: fromIsoDate(value.replaceAll("/", "-")), format: "yyyy/mm/dd", align: "left" };
  }
  if (column.kind === "text") return { type: String, value, wrap: value.includes("\n") };
  return { type: Number, value: Number(value), format: excelFormat(column, value) };
}

/** 表の上に、何を、どの会社が、いつ、どの条件で出力したものかを示す */
function heading(title: string, conditions: readonly string[], { companyName, issuedAt }: Issue): Cell[][] {
  return [
    [{ type: String, value: title, fontWeight: "bold", fontSize: 14 }],
    [{ type: String, value: companyName }],
    [{ type: String, value: `出力日時: ${issuedAt}` }],
    ...(conditions.length > 0 ? [[{ type: String, value: conditions.join(" / ") }]] : []),
    [],
  ] as Cell[][];
}

/** シート名に使えない記号を置き換え、31 文字以内で重ならない名前にする */
function sheetNames(titles: string[]): string[] {
  const used = new Set<string>();
  return titles.map((title) => {
    const base = title.replace(/[\\/?*[\]:]/g, "・").slice(0, 28);
    let name = base;
    for (let number = 2; used.has(name); number += 1) name = `${base}_${number}`;
    used.add(name);
    return name;
  });
}

function tableSheet(table: PreparedTable, title: string, conditions: readonly string[], issue: Issue) {
  const head = heading(title, conditions, issue);
  return {
    data: [
      ...head,
      table.columns.map(
        (column): Cell => ({
          type: String,
          value: column.label,
          fontWeight: "bold",
          backgroundColor: HEADER_COLOR,
          align: column.kind === "number" || column.kind === "yen" ? "right" : "left",
        }),
      ),
      ...table.rows.map((row) => table.columns.map((column, index) => cellOf(column, row[index]!))),
      ...(table.total
        ? [
            table.columns.map((column, index): Cell => {
              const cell = cellOf(column, table.total![index]!);
              const style = { fontWeight: "bold", backgroundColor: TOTAL_COLOR } as const;
              return { ...(cell && typeof cell === "object" && "value" in cell ? cell : { type: String, value: "" }), ...style } as Cell;
            }),
          ]
        : []),
    ],
    stickyRowsCount: head.length + 1,
    columns: table.columns.map(({ width }) => ({ width: Math.min(MAX_WIDTH, width + 3) })),
    orientation: "landscape" as const,
  };
}

export async function toExcel(document: ExportDocument, issue: Issue): Promise<Blob> {
  const { title, conditions, summary, tables } = document;
  const isSingle = tables.length === 1 && !summary;
  const names = sheetNames([...(summary ? ["概要"] : []), ...tables.map((table) => table.title)]);
  const sheets = [
    ...(summary
      ? [
          {
            data: [
              ...heading(title, conditions, issue),
              ...summary.map(({ label, value, note }): Cell[] => [
                { type: String, value: label, backgroundColor: HEADER_COLOR },
                { type: String, value, fontWeight: "bold", align: "right" },
                { type: String, value: note ?? "", align: "left", indent: 1 },
              ]),
            ],
            columns: [{ width: 30 }, { width: 24 }, { width: 60 }],
            orientation: "landscape" as const,
          },
        ]
      : []),
    ...tables.map((table) => tableSheet(table, isSingle ? title : `${title} ${table.title}`, conditions, issue)),
  ];
  return writeXlsxFile(
    sheets.map((sheet, index) => ({ ...sheet, sheet: names[index]! })),
    { fontFamily: "Yu Gothic", fontSize: 10 },
  ).toBlob();
}
