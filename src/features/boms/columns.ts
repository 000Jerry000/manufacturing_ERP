import type { BomListRow, RequirementRow } from "@/features/boms/queries";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import { Decimal } from "@/lib/money";

export const BOM_LIST_COLUMNS: readonly Column<BomListRow>[] = [
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["図番", (row) => row.drawingNumber],
  ["区分", (row) => row.category.name],
  ["使用中の版", (row) => row.current?.revision.toString() ?? "", "number"],
  ["適用開始日", (row) => (row.current ? formatDate(row.current.effectiveFrom) : "")],
  ["部材の点数", (row) => row.current?._count.lines.toString() ?? "", "number"],
  ["次の版", (row) => row.next?.revision.toString() ?? "", "number"],
  ["次の版の適用開始日", (row) => (row.next ? formatDate(row.next.effectiveFrom) : "")],
  ["版の数", (row) => String(row.versionCount), "number"],
];

/** いま使える在庫では足りない数 */
export const shortageOf = ({ required, position }: RequirementRow) =>
  Decimal.max(required.sub(Decimal.max(position.available, 0)), 0);

export const requirementColumns = (showCost: boolean): readonly Column<RequirementRow>[] => [
  ["種類", (row) => ITEM_TYPE_LABELS[row.component.type]],
  ["コード", (row) => row.component.code],
  ["品名", (row) => row.component.name],
  ["必要数", (row) => row.required.toString(), "number"],
  ["単位", (row) => row.component.unit],
  ["手持ちの在庫", (row) => row.position.onHand.toString(), "number"],
  ["使える在庫", (row) => row.position.available.toString(), "number"],
  ["不足", (row) => shortageOf(row).toString(), "number"],
  ...(showCost
    ? ([
        ["標準単価", (row) => row.component.standardCost.toString(), "number"],
        ["金額", (row) => row.required.mul(row.component.standardCost.toString()).toDecimalPlaces(0).toString(), "number"],
      ] as const satisfies readonly Column<RequirementRow>[])
    : []),
];
