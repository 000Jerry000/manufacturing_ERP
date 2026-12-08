import { type PreparedColumn, type PreparedTable, displayCell } from "@/server/export/document";
import { splitForLineBreak } from "@/server/pdf/line-break";

/**
 * PDF の表の割り付け。長い表を 1 つの要素としてページに分けさせると、行数の 2 乗の時間がかかるため、
 * 文字の幅から行の高さを見積もり、ページごとに印刷する行を先に決める。単位はすべてポイント。
 */

export const FONT_SIZE = 7.5;
export const LINE_HEIGHT = 1.45;
export const CELL_PADDING = { vertical: 2, horizontal: 3.5 };
export const MARGIN = { side: 30, top: 30, bottom: 40 };
/** A4 横の、余白を除いた大きさ */
export const CONTENT = { width: 841.89 - MARGIN.side * 2, height: 595.28 - MARGIN.top - MARGIN.bottom };
export const TITLE_HEIGHT = 32;
const NOTE_HEIGHT = 24;
const ROW_EXTRA = CELL_PADDING.vertical * 2 + 1;

/** 文字の列は、この幅(文字の大きさに対する倍率)までは折り返して詰められる */
const MIN_TEXT_EM = 9;
/** 1 つのセルに印刷する行数。行の途中では改ページしないため、1 ページに収まる長さにする */
const MAX_LINES = 12;

/** 文字の幅。はみ出さないように、太字の幅に合わせて大きめに見積もる */
function charEm(char: string): number {
  if (!/[ -~¥–]/.test(char)) return 1;
  if (/[ !',.:;|ijl()[\]{}/\\-]/.test(char)) return 0.39;
  if (/[0-9¥–+<=>#$*?^_~"rstfcz]/.test(char)) return 0.6;
  return /[%@mwMW]/.test(char) ? 1.01 : 0.77;
}

const textEm = (text: string) => Array.from(text).reduce((total, char) => total + charEm(char), 0);

/** 改行できる位置で折り返したときの、各行の文字 */
function wrapLine(line: string, maxEm: number): string[] {
  const lines = [""];
  let used = 0;
  for (const { string } of splitForLineBreak(line)) {
    const width = textEm(string);
    if (used > 0 && used + width > maxEm) {
      lines.push("");
      used = 0;
    }
    lines[lines.length - 1] += string;
    // 1 行に収まらない長さの英数字は、次の行にはみ出したものとして数える
    for (used += width; used > maxEm; used -= maxEm) if (used > maxEm) lines.push("");
  }
  return lines;
}

/** 途中で分けない英数字(品番やメールアドレスなど)の、もっとも長い部分の幅 */
const longestPart = (text: string) => Math.max(0, ...splitForLineBreak(text).map(({ string }) => textEm(string)));

const wrapText = (text: string, maxEm: number) => text.split("\n").flatMap((line) => wrapLine(line, maxEm));

const isFlexible = ({ kind }: PreparedColumn) => kind === "text";

type ColumnWidth = { natural: number; minimum: number };

function columnWidths({ columns, rows, total }: PreparedTable): ColumnWidth[] {
  const toPoint = (em: number) => Math.min(em * FONT_SIZE + CELL_PADDING.horizontal * 2, CONTENT.width / 2);
  return columns.map((column, index) => {
    const texts = [...rows, ...(total ? [total] : [])].flatMap((row) => displayCell(column, row[index]!).split("\n"));
    const widest = Math.max(...texts.map(textEm), 0);
    const natural = Math.max(widest, textEm(column.label));
    // 数値と日付は折り返さない。見出しは、どの列でも折り返せる
    const minimum = Math.max(
      isFlexible(column) ? Math.max(Math.min(widest, MIN_TEXT_EM), ...texts.map(longestPart)) : widest,
      Math.min(textEm(column.label), 4),
    );
    return { natural: toPoint(natural), minimum: toPoint(minimum) };
  });
}

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

export type Panel = { index: number; width: number }[];

/**
 * 列の幅を決める。数値と日付は折り返さず、長い文字の列を詰めて収める。
 * それでも 1 枚に収まらない表は、先頭の列を繰り返して、左右に分けて印刷する。
 */
export function layoutPanels(table: PreparedTable): Panel[] {
  const widths = columnWidths(table);
  const groups: number[][] = [[]];
  widths.forEach(({ minimum }, index) => {
    const used = total(groups.at(-1)!.map((column) => widths[column]!.minimum));
    if (used + minimum > CONTENT.width) groups.push([0]);
    groups.at(-1)!.push(index);
  });
  return groups.map((indexes) => {
    const spare = CONTENT.width - total(indexes.map((index) => widths[index]!.minimum));
    const wanted = total(indexes.map((index) => widths[index]!.natural - widths[index]!.minimum).map((value) => Math.max(0, value)));
    const ratio = wanted > 0 ? Math.min(1, spare / wanted) : 0;
    return indexes.map((index) => {
      const { minimum, natural } = widths[index]!;
      return { index, width: minimum + Math.max(0, natural - minimum) * ratio };
    });
  });
}

const emOf = (width: number) => (width - CELL_PADDING.horizontal * 2) / FONT_SIZE + 0.01;

/** 長い文章を、決めた行数で切る */
export function clampText(text: string, width: number): string {
  const lines = wrapText(text, emOf(width));
  if (lines.length <= MAX_LINES) return text;
  const kept = lines.slice(0, MAX_LINES).join("");
  return `${text.replaceAll("\n", "").startsWith(kept) ? cutLike(text, kept.length) : kept}…`;
}

/** 元の改行を残したまま、改行を除いた先頭の length 文字までを取り出す */
function cutLike(text: string, length: number): string {
  let rest = length - 1;
  let end = 0;
  for (; end < text.length && rest > 0; end += 1) if (text[end] !== "\n") rest -= 1;
  return text.slice(0, end);
}

type TextRow = { cells: string[]; height: number };

function layoutRow(table: PreparedTable, panel: Panel, values: readonly string[]): TextRow {
  let lines = 1;
  const cells = panel.map(({ index, width }) => {
    const column = table.columns[index]!;
    const text = isFlexible(column) ? clampText(displayCell(column, values[index]!), width) : displayCell(column, values[index]!);
    if (isFlexible(column)) lines = Math.max(lines, wrapText(text, emOf(width)).length);
    return text;
  });
  return { cells, height: lines * FONT_SIZE * LINE_HEIGHT + ROW_EXTRA };
}

function headHeight(table: PreparedTable, panel: Panel): number {
  const lines = Math.max(...panel.map(({ index, width }) => wrapText(table.columns[index]!.label, emOf(width)).length));
  return lines * FONT_SIZE * LINE_HEIGHT + ROW_EXTRA;
}

/** 1 ページに印刷する、表のひと続きの部分 */
export type Segment = {
  table: PreparedTable;
  panel: Panel;
  /** 表の見出し。前のページの続きや、表が 1 つだけの一覧では付けない */
  title: string | null;
  rows: string[][];
  total: readonly string[] | null;
  isEmpty: boolean;
  /** 省略した内容があるときの注記 */
  hasNote: boolean;
};

/** 表をページに割り付ける。firstPageHeight は、1 ページ目の見出しと主な数字に使う高さ */
export function paginate(tables: readonly PreparedTable[], firstPageHeight: number, showTitles: boolean): Segment[][] {
  const pages: Segment[][] = [[]];
  let room = CONTENT.height - firstPageHeight;
  for (const table of tables) {
    const panels = layoutPanels(table);
    panels.forEach((panel, position) => {
      const hasTitle = showTitles || panels.length > 1;
      const title = hasTitle
        ? `${table.title}(${table.rows.length}件)${panels.length > 1 ? ` ${position + 1} / ${panels.length}` : ""}`
        : null;
      const head = headHeight(table, panel);
      const rows = table.rows.map((values) => layoutRow(table, panel, values));
      const totalRow = table.total && table.rows.length > 0 ? layoutRow(table, panel, table.total) : null;
      const hasNote =
        position === panels.length - 1 &&
        panels.some((columns) =>
          columns.some(({ index, width }) => {
            const column = table.columns[index]!;
            return isFlexible(column) && table.rows.some((values) => clampText(values[index]!, width) !== values[index]);
          }),
        );

      // 見出しだけがページの下に残らないように、最初の行まで入らなければ次のページから始める
      const opening = (hasTitle ? TITLE_HEIGHT : 0) + head + (rows[0]?.height ?? NOTE_HEIGHT);
      if (opening > room && pages.at(-1)!.length > 0) {
        pages.push([]);
        room = CONTENT.height;
      }
      const open = (segmentTitle: string | null) => {
        const segment: Segment = { table, panel, title: segmentTitle, rows: [], total: null, isEmpty: rows.length === 0, hasNote: false };
        pages.at(-1)!.push(segment);
        room -= (segmentTitle ? TITLE_HEIGHT : 0) + head;
        return segment;
      };
      const reserve = (height: number) => {
        if (height > room) {
          pages.push([]);
          room = CONTENT.height;
          segment = open(null);
        }
        room -= height;
      };
      let segment = open(title);
      for (const row of rows) {
        reserve(row.height);
        segment.rows.push(row.cells);
      }
      if (rows.length === 0) reserve(NOTE_HEIGHT);
      if (totalRow) {
        reserve(totalRow.height);
        segment.total = totalRow.cells;
      }
      if (hasNote) {
        reserve(NOTE_HEIGHT);
        segment.hasNote = true;
      }
    });
  }
  return pages;
}
