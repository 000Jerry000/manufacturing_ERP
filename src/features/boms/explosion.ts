import { requirementFor } from "@/features/products/bom";
import type { BomLineRow, BomRow } from "@/features/products/queries";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";

export type BomNode = {
  /** 木の中の位置。同じ部材が複数の場所に現れても区別できる */
  path: string;
  component: BomLineRow["component"];
  line: Pick<BomLineRow, "quantity" | "lossRate" | "notes">;
  /** 親を作る数に対する必要数 */
  required: Decimal;
  /** 半製品の場合に使った、構成の版 */
  revision: number | null;
  children: BomNode[];
};

/** 誤って循環ができていても、止まらなくならないようにする */
const MAX_DEPTH = 20;

/**
 * 部品構成を、材料までたどって展開する。
 * 半製品は在庫を使わず、必要な数をすべて作るものとして計算する。
 */
export function explodeBom(
  root: Pick<BomRow, "lines">,
  quantity: DecimalInput,
  boms: ReadonlyMap<string, BomRow>,
  depth = 1,
  prefix = "",
): BomNode[] {
  return root.lines.map((line) => {
    const required = requirementFor(line, line.component.unit, quantity);
    const path = `${prefix}/${line.componentItemId}`;
    const bom = depth < MAX_DEPTH ? boms.get(line.componentItemId) : undefined;
    return {
      path,
      component: line.component,
      line,
      required,
      revision: bom?.revision ?? null,
      children: bom ? explodeBom(bom, required, boms, depth + 1, path) : [],
    };
  });
}

/** 木の中に何度現れる品目も 1 行にまとめ、必要数を合計する */
export function totalRequirements(nodes: BomNode[]) {
  const totals = new Map<string, { component: BomNode["component"]; required: Decimal }>();
  const visit = (node: BomNode) => {
    const previous = totals.get(node.component.id);
    totals.set(node.component.id, {
      component: node.component,
      required: (previous?.required ?? new Decimal(0)).add(node.required),
    });
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return [...totals.values()].toSorted(
    (a, b) => a.component.type.localeCompare(b.component.type) || a.component.code.localeCompare(b.component.code),
  );
}

/** 材料だけの標準単価の合計(半製品の加工費は含まない) */
export const materialCostOf = (totals: ReturnType<typeof totalRequirements>): Decimal =>
  totals
    .filter((row) => row.component.type === "MATERIAL")
    .reduce((total, row) => total.add(row.required.mul(toDecimal(row.component.standardCost))), new Decimal(0))
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
