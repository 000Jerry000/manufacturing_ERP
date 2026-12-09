import "server-only";
import { toLineItemOption } from "@/features/lookup/options";
import type { LineItemOption } from "@/features/lookup/types";
import type { Prisma } from "@/generated/prisma/client";
import type { LineValues } from "@/lib/document-lines";
import { toIsoDate } from "@/lib/format";

type DocumentLine = {
  itemId: string | null;
  name: string;
  specification: string;
  quantity: Prisma.Decimal;
  unit: string;
  unitPrice: Prisma.Decimal;
  discountRate?: Prisma.Decimal;
  taxRate: number;
  dueDate?: Date;
  notes: string;
};

type SalesLine = DocumentLine & { item: Prisma.ItemGetPayload<{ include: { product: true } }> | null };

/** 登録済みの明細を、入力欄の値に戻す */
export const toLineValues = (line: DocumentLine): LineValues => ({
  itemId: line.itemId ?? "",
  name: line.name,
  specification: line.specification,
  quantity: line.quantity.toString(),
  unit: line.unit,
  unitPrice: line.unitPrice.toString(),
  discountRate: line.discountRate && !line.discountRate.isZero() ? line.discountRate.toString() : "",
  taxRate: String(line.taxRate),
  dueDate: line.dueDate ? toIsoDate(line.dueDate) : "",
  notes: line.notes,
});

export const toLineItems = (lines: SalesLine[]): LineItemOption[] =>
  lines.flatMap(({ item }) =>
    item?.product
      ? [toLineItemOption({ ...item.product, item })]
      : [],
  );
