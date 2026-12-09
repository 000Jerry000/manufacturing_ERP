import { ChevronRight } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { RelatedLink } from "@/components/common/detail-card";
import { StatusBadge } from "@/components/common/status-badge";
import type { BomNode } from "@/features/boms/explosion";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";

type BomTreeProps = {
  root: { code: string; name: string; unit: string; quantity: string; revision: number };
  nodes: BomNode[];
  canViewMaterials: boolean;
};

/** スマートフォンでは、品目と必要数だけを並べ、計算の元になる数量とロス率は品目の下に示す */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t px-4 py-2 sm:grid-cols-[minmax(0,1fr)_7rem_4.5rem_8rem]";

/** 部品構成の木。半製品は、見出しを押すと開閉できる */
export function BomTree({ root, nodes, canViewMaterials }: BomTreeProps) {
  return (
    <div className="text-[13px]">
      <div className={cn(ROW, "border-t-0 bg-surface text-xs font-bold text-neutral")}>
        <span>品目</span>
        <span className="text-right max-sm:hidden">数量(1つあたり)</span>
        <span className="text-right max-sm:hidden">ロス率</span>
        <span className="text-right">必要数</span>
      </div>
      <div className={cn(ROW, "border-t-0 font-bold")}>
        <span className="truncate">
          <span className="mr-2 tabular-nums">{root.code}</span>
          {root.name}
          <span className="ml-2 text-xs font-normal text-muted-foreground">第{root.revision}版</span>
        </span>
        <span className="max-sm:hidden" />
        <span className="max-sm:hidden" />
        <span className="text-right tabular-nums">
          {formatDecimal(root.quantity)} {root.unit}
        </span>
      </div>
      <ul aria-label="部品構成の木">
        {nodes.map((node) => (
          <TreeItem key={node.path} node={node} level={1} canViewMaterials={canViewMaterials} />
        ))}
      </ul>
    </div>
  );
}

function TreeItem({ node, level, canViewMaterials }: { node: BomNode; level: number; canViewMaterials: boolean }) {
  if (node.children.length === 0) {
    return (
      <li className={ROW}>
        <NodeCells node={node} level={level} canViewMaterials={canViewMaterials} />
      </li>
    );
  }
  return (
    <li>
      <details open className="group/node">
        <summary className={cn(ROW, "cursor-pointer list-none hover:bg-row-hover [&::-webkit-details-marker]:hidden")}>
          <NodeCells
            node={node}
            level={level}
            canViewMaterials={canViewMaterials}
            marker={
              <ChevronRight
                className="size-4 shrink-0 transition-transform [details[open]>summary_&]:rotate-90"
                aria-hidden
              />
            }
          />
        </summary>
        <ul>
          {node.children.map((child) => (
            <TreeItem key={child.path} node={child} level={level + 1} canViewMaterials={canViewMaterials} />
          ))}
        </ul>
      </details>
    </li>
  );
}

function NodeCells({ node, level, canViewMaterials, marker }: {
  node: BomNode;
  level: number;
  canViewMaterials: boolean;
  marker?: ReactNode;
}) {
  const { component, line } = node;
  const isMaterial = component.type === "MATERIAL";
  return (
    <>
      <span
        className="flex min-w-0 flex-wrap items-center gap-1.5 pl-[calc(var(--level)*0.75rem)] sm:flex-nowrap sm:pl-[calc(var(--level)*1.5rem)]"
        style={{ "--level": level } as CSSProperties}
      >
        {marker ?? <span className="h-px w-3 shrink-0 bg-input" aria-hidden />}
        <span className="min-w-0 max-sm:flex-1 sm:truncate">
          <RelatedLink
            href={isMaterial ? `/materials/${component.id}` : `/boms/${component.id}`}
            allowed={!isMaterial || canViewMaterials}
          >
            <span className="mr-2 tabular-nums">{component.code}</span>
            {component.name}
          </RelatedLink>
          {line.notes && <span className="ml-2 text-xs text-muted-foreground">{line.notes}</span>}
          <span className="block text-xs text-muted-foreground tabular-nums sm:hidden">
            1つあたり {formatDecimal(line.quantity)}
            {component.unit}、ロス率 {line.lossRate.toString()}%
          </span>
        </span>
        {!isMaterial && (
          <StatusBadge tone="info">{node.revision ? `製品・半製品 第${node.revision}版` : "製品・半製品"}</StatusBadge>
        )}
        {!component.isActive && <StatusBadge tone="warning">使用停止</StatusBadge>}
      </span>
      <span className="text-right tabular-nums max-sm:hidden">
        {formatDecimal(line.quantity)} {component.unit}
      </span>
      <span className="text-right tabular-nums max-sm:hidden">{line.lossRate.toString()}%</span>
      <span className="text-right font-medium tabular-nums">
        {formatDecimal(node.required)} {component.unit}
      </span>
    </>
  );
}
