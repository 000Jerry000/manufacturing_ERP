import { URGENCY } from "@/features/replenishment/calc";
import type { Suggestion } from "@/features/replenishment/queries";
import type { Column } from "@/lib/audit";
import { formatDate, fromIsoDate } from "@/lib/format";

const PRICE_COLUMNS: readonly Column<Suggestion>[] = [
  ["標準仕入単価", (row) => row.unitPrice.toString(), "number"],
  ["見込みの金額", (row) => row.amount.toString(), "number"],
];

export const suggestionColumns = (showPrice: boolean): readonly Column<Suggestion>[] => [
  ["材料コード", ({ position }) => position.code],
  ["品名", ({ position }) => position.name],
  ["材質・仕様", (row) => row.specification],
  ["区分", (row) => row.category.name],
  ["標準仕入先", (row) => row.supplier?.name ?? ""],
  ["調達日数", ({ position }) => String(position.leadTimeDays), "number"],
  ["単位", ({ position }) => position.unit],
  ["手持ち", ({ position }) => position.onHand.toString(), "number"],
  ["引当", ({ position }) => position.allocated.toString(), "number"],
  ["計画中の所要", ({ position }) => position.planned.toString(), "number"],
  ["発注残", ({ position }) => position.onOrder.toString(), "number"],
  ["依頼中", ({ position }) => position.requested.toString(), "number"],
  ["見込み", (row) => row.projected.toString(), "number"],
  ["安全在庫", ({ position }) => position.safetyStock.toString(), "number"],
  ["発注点", ({ position }) => position.reorderPoint.toString(), "number"],
  ["安全在庫を下回る日", (row) => (row.belowSafetyOn ? formatDate(fromIsoDate(row.belowSafetyOn)) : "")],
  ["欠品する日", (row) => (row.stockoutOn ? formatDate(fromIsoDate(row.stockoutOn)) : "")],
  ["発注の期限", (row) => formatDate(fromIsoDate(row.orderBy))],
  ["緊急度", (row) => URGENCY[row.urgency].label],
  ["手配する数", (row) => row.quantity.toString(), "number"],
  ...(showPrice ? PRICE_COLUMNS : []),
];
