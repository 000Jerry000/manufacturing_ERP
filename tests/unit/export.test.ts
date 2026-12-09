import { describe, expect, it } from "vitest";
import type { Column } from "@/lib/audit";
import { listConditions } from "@/server/export/conditions";
import { displayCell, excelFormat, prepareTable } from "@/server/export/document";
import { CONTENT, paginate } from "@/server/export/pdf-layout";

type Row = { day: string; name: string; amount: string; rate: string };
const columns: readonly Column<Row>[] = [
  ["日付", (row) => row.day],
  ["品名", (row) => row.name],
  ["金額(円)", (row) => row.amount, "yen"],
  ["率(%)", (row) => row.rate, "number"],
];
const rows: Row[] = [
  { day: "2026/12/07", name: "精密シャフト", amount: "1234567", rate: "12.5" },
  { day: "", name: "ブラケット", amount: "-1200", rate: "8" },
];

describe("出力する表", () => {
  const table = prepareTable({ title: "試験", columns, rows, total: ["合計", "", "1233367", ""] });

  it("列の種類と桁数を決め、金額の見出しから単位を省く", () => {
    expect(table.columns.map(({ label, kind, digits }) => [label, kind, digits])).toEqual([
      // 合計の行に文字が入る列は、日付として扱わない
      ["日付", "text", 0],
      ["品名", "text", 0],
      ["金額", "yen", 0],
      ["率(%)", "number", 1],
    ]);
    expect(prepareTable({ title: "試験", columns, rows }).columns[0]!.kind).toBe("date");
  });

  it("金額は「¥」と桁区切り、率は小数の桁をそろえて表示する", () => {
    const [, , amount, rate] = table.columns;
    expect(displayCell(amount!, "1234567")).toBe("¥1,234,567");
    expect(displayCell(amount!, "-1200")).toBe("-¥1,200");
    expect(displayCell(amount!, "")).toBe("");
    expect(displayCell(rate!, "8")).toBe("8.0");
    expect(excelFormat(amount!, "1234567")).toBe('"¥"#,##0;-"¥"#,##0');
    expect(excelFormat(rate!, "8")).toBe("#,##0.0");
  });

  it("桁の多い数量は、必要な桁だけを表示する", () => {
    const quantity: readonly Column<string>[] = [["数量", (value) => value, "number"]];
    const column = prepareTable({ title: "試験", columns: quantity, rows: ["0.0125", "1200"] }).columns[0]!;
    expect(displayCell(column, "1200")).toBe("1,200");
    expect(displayCell(column, "0.0125")).toBe("0.0125");
    expect(excelFormat(column, "1200")).toBe("#,##0");
  });
});

describe("PDF の割り付け", () => {
  const many = Array.from({ length: 120 }, (_, index) => ({ ...rows[0]!, name: `品目${index + 1}` }));
  const table = prepareTable({ title: "明細", columns, rows: many, total: ["合計", "", "148148040", ""] });

  it("すべての行を 1 回ずつ印刷し、合計は最後のページだけに付ける", () => {
    const pages = paginate([table], 100, false);
    expect(pages.length).toBeGreaterThan(1);
    const printed = pages.flat().flatMap((segment) => segment.rows.map((row) => row[1]));
    expect(printed).toEqual(many.map(({ name }) => name));
    expect(pages.flat().filter(({ total }) => total !== null)).toEqual([pages.at(-1)!.at(-1)]);
  });

  it("幅に収まらない表は、先頭の列を繰り返して左右に分ける", () => {
    const wide: readonly Column<Row>[] = [
      columns[1]!,
      ...Array.from({ length: 24 }, (_, index): Column<Row> => [`金額${index + 1}`, ({ amount }) => amount, "yen"]),
    ];
    const segments = paginate([prepareTable({ title: "広い表", columns: wide, rows })], 0, false).flat();
    expect(segments.length).toBeGreaterThan(1);
    expect(segments.map(({ panel }) => panel[0]!.index)).toEqual(segments.map(() => 0));
    expect(segments.flatMap(({ panel }) => panel.slice(1).map(({ index }) => index))).toEqual(
      Array.from({ length: 24 }, (_, index) => index + 1),
    );
    for (const { panel } of segments) {
      expect(panel.reduce((total, { width }) => total + width, 0)).toBeLessThanOrEqual(CONTENT.width + 0.01);
    }
  });

  it("該当する行のない表も、見出しを印刷する", () => {
    const [page] = paginate([prepareTable({ title: "明細", columns, rows: [] })], 0, true);
    expect(page).toMatchObject([{ title: "明細(0件)", isEmpty: true, rows: [], total: null }]);
  });
});

it("一覧の検索条件を、出力した範囲として示す", () => {
  expect(
    listConditions({ from: "2026-11-01", to: "2026-11-30", q: "シャフト", status: "OPEN", customer: "ALL", page: "2" }),
  ).toEqual(["期間: 2026/11/01〜2026/11/30", "検索語: シャフト", "絞り込み: 状態"]);
  expect(listConditions({ month: "2026-11", to: "2026-11-30" })).toEqual(["期間: 〜2026/11/30", "対象の月: 2026年11月"]);
  expect(listConditions({})).toEqual([]);
});
