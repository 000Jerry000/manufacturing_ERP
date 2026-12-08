import type { ReactNode } from "react";

/**
 * 表の見た目の決まり。狭い画面では、1 行を 1 枚のカードにして、見出しを値の上に付ける。
 * display を変えると表としての読み上げが失われるため、role も指定すること。
 */
export const ALIGN_CLASS = {
  right: "text-right tabular-nums",
  center: "text-center",
  /** 行の番号。カードにしたときは、並びで分かるため表示しない */
  index: "w-12 text-right tabular-nums",
  /** ボタンを置く列。列が多くて横に動かすときも押せるように、右に固定する */
  action:
    "text-right sm:sticky sm:right-0 sm:z-[3] sm:bg-inherit sm:transition-shadow sm:group-data-more/table:shadow-[-6px_0_8px_-6px_rgb(16_35_63/0.28)]",
} as const;

export type TableAlign = keyof typeof ALIGN_CLASS;

export const STACKED = {
  table: "max-sm:block",
  header: "max-sm:sr-only",
  body: "max-sm:block",
  row: "max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:gap-y-2 max-sm:px-4 max-sm:py-3",
  cell: "max-sm:min-w-0 max-sm:w-auto! max-sm:max-w-none! max-sm:p-0! max-sm:text-left max-sm:break-words max-sm:whitespace-normal max-sm:before:block max-sm:before:text-[11px] max-sm:before:leading-4 max-sm:before:font-normal max-sm:before:text-muted-foreground max-sm:before:content-[attr(data-label)] max-sm:empty:hidden",
  /** 番号や名称など、カードの見出しになる最初の列 */
  firstCell: "max-sm:col-span-2 max-sm:text-sm max-sm:font-bold max-sm:before:hidden",
} as const;

/**
 * 横に動かして見る表でも、どの行かが分かるように、最初の列を左に固定する。
 * 背景は行から受け継ぐため、行の色は不透明にすること。
 */
export const PINNED = {
  cell: "sticky left-0 z-[1] bg-inherit transition-shadow group-data-scrolled/table:shadow-[6px_0_8px_-6px_rgb(16_35_63/0.28)]",
  /** カードにして見せる表では、スマートフォンでは固定しない */
  stacked: "max-sm:static max-sm:shadow-none!",
} as const;

/** 幅が足りずに省略した文字は、マウスを重ねると全文を表示する */
export const truncatedTitle = (value: ReactNode, className?: string) =>
  typeof value === "string" && className?.includes("truncate") ? value : undefined;
