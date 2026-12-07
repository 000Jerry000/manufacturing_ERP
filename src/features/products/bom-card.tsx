import { ListTree, Pencil } from "lucide-react";
import Link from "next/link";
import { RelatedLink } from "@/components/common/detail-card";
import { EmptyRow } from "@/components/common/list-controls";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requiredQuantity, standardMaterialCost } from "@/features/products/bom";
import type { BomLineRow } from "@/features/products/queries";
import { formatDecimal, formatYen } from "@/lib/format";

type BomCardProps = {
  productId: string;
  productUnit: string;
  lines: BomLineRow[];
  canEdit: boolean;
  canViewMaterials: boolean;
  showCost: boolean;
};

/** 製品の部品構成。原価を見られる人には標準部材費も表示する */
export function BomCard({
  productId,
  productUnit,
  lines,
  canEdit,
  canViewMaterials,
  showCost,
}: BomCardProps) {
  const columnCount = showCost ? 7 : 5;
  return (
    <section className="rounded-lg border bg-card">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-base font-medium">部品構成(製品1{productUnit}あたり)</h2>
        <span className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/boms/${productId}`}>
              <ListTree />
              版と構成の木
            </Link>
          </Button>
          {canEdit && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/products/${productId}/bom`}>
                <Pencil />
                構成を編集
              </Link>
            </Button>
          )}
        </span>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>コード</TableHead>
            <TableHead>部材</TableHead>
            <TableHead className="text-right">数量</TableHead>
            <TableHead className="text-right">ロス率</TableHead>
            <TableHead className="text-right">必要数</TableHead>
            {showCost && <TableHead className="text-right">標準単価</TableHead>}
            {showCost && <TableHead className="text-right">部材費</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.length === 0 && (
            <EmptyRow colSpan={columnCount}>部品構成が登録されていません。</EmptyRow>
          )}
          {lines.map(({ component, ...line }) => {
            const isMaterial = component.type === "MATERIAL";
            return (
              <TableRow key={line.id}>
                <TableCell className="tabular-nums">{component.code}</TableCell>
                <TableCell>
                  <RelatedLink
                    href={`/${isMaterial ? "materials" : "products"}/${component.id}`}
                    allowed={!isMaterial || canViewMaterials}
                  >
                    {component.name}
                  </RelatedLink>
                  <span className="ml-2 inline-flex gap-1">
                    {!isMaterial && <StatusBadge tone="info">製品・半製品</StatusBadge>}
                    {!component.isActive && <StatusBadge tone="warning">使用停止</StatusBadge>}
                  </span>
                  {line.notes && <span className="block text-xs text-muted-foreground">{line.notes}</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatDecimal(line.quantity)} {component.unit}
                </TableCell>
                <TableCell className="text-right tabular-nums">{line.lossRate.toString()}%</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatDecimal(requiredQuantity(line).toDecimalPlaces(4))} {component.unit}
                </TableCell>
                {showCost && (
                  <TableCell className="text-right tabular-nums">
                    {formatYen(component.standardCost)}
                  </TableCell>
                )}
                {showCost && (
                  <TableCell className="text-right tabular-nums">
                    {formatYen(standardMaterialCost([{ ...line, component }]))}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
        {showCost && lines.length > 0 && (
          <TableFooter>
            <TableRow>
              <TableCell colSpan={columnCount - 1} className="text-right">
                標準部材費の合計
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatYen(standardMaterialCost(lines))}
              </TableCell>
            </TableRow>
          </TableFooter>
        )}
      </Table>
    </section>
  );
}
