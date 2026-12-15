import type { LineItemOption, LookupOption, SalesCustomerOption } from "@/features/lookup/types";
import type { Prisma } from "@/generated/prisma/client";
import { formatPaymentTerms } from "@/lib/payment-terms";

/** 選択欄の検索結果と、編集画面を開いたときの初期表示で、同じ形のデータを使うための変換 */

type SalesCustomerRow = Prisma.CustomerGetPayload<object> & {
  salesRep: (LookupOption & { retirementDate: Date | null }) | null;
};

export function toSalesCustomerOption(row: SalesCustomerRow): SalesCustomerOption {
  const { salesRep } = row;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    taxRounding: row.taxRounding,
    paymentTerms: formatPaymentTerms(row),
    address: row.address,
    salesRep:
      salesRep && !salesRep.retirementDate
        ? { id: salesRep.id, code: salesRep.code, name: salesRep.name }
        : null,
  };
}

export const productSpecification = (product: { drawingNumber: string; revision: string }) =>
  [product.drawingNumber, product.revision && `改訂${product.revision}`].filter(Boolean).join(" ");

export function toLineItemOption(
  row: Prisma.ProductGetPayload<{ include: { item: true } }>,
): LineItemOption {
  return {
    id: row.item.id,
    code: row.item.code,
    name: row.item.name,
    unit: row.item.unit,
    specification: productSpecification(row),
    unitPrice: row.standardPrice.isZero() ? "" : row.standardPrice.toString(),
    description: row.drawingNumber,
  };
}

/** 指示書の選択肢。番号をコード、製品を名称として扱う */
export const toProductionOrderOption = (row: {
  id: string;
  number: string;
  item: { code: string; name: string };
}): LookupOption => ({ id: row.id, code: row.number, name: `${row.item.code} ${row.item.name}` });

export const materialSpecification = (material: { grade: string; dimensions: string }) =>
  [material.grade, material.dimensions].filter(Boolean).join(" ").slice(0, 100);

type PurchaseItemRow = Prisma.MaterialGetPayload<{ include: { item: true } }> & {
  defaultSupplier?: (LookupOption & { isActive: boolean }) | null;
};

/** showPrice を false にすると、標準仕入単価を渡さない */
export function toPurchaseItemOption(row: PurchaseItemRow, showPrice = true): LineItemOption {
  const { defaultSupplier: supplier } = row;
  return {
    id: row.item.id,
    code: row.item.code,
    name: row.item.name,
    unit: row.item.unit,
    specification: materialSpecification(row),
    unitPrice: !showPrice || row.item.standardCost.isZero() ? "" : row.item.standardCost.toString(),
    supplier: supplier?.isActive ? { id: supplier.id, code: supplier.code, name: supplier.name } : null,
  };
}
