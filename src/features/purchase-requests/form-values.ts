import "server-only";
import { toLineValues } from "@/features/lookup/line-values";
import { toPurchaseItemOption } from "@/features/lookup/options";
import type { PurchaseRequestDetail } from "@/features/purchase-requests/queries";
import type { PurchaseRequestFormValues } from "@/features/purchase-requests/schema";
import { NOT_SELECTED } from "@/lib/fields";
import { toIsoDate } from "@/lib/format";

/** showPrice を false にすると、見込みの単価を画面に渡さない。保存しても、登録済みの単価は変わらない */
export function purchaseRequestFormProps(request: PurchaseRequestDetail, showPrice: boolean) {
  const defaultValues: PurchaseRequestFormValues = {
    requestDate: toIsoDate(request.requestDate),
    departmentId: request.departmentId ?? NOT_SELECTED,
    purpose: request.purpose,
    notes: request.notes,
    lines: request.lines.map((line) => ({
      ...toLineValues({ ...line, taxRate: 10, dueDate: line.desiredDate }),
      ...(!showPrice && { unitPrice: "" }),
      supplierId: line.supplierId ?? "",
    })) as PurchaseRequestFormValues["lines"],
  };
  return {
    defaultValues,
    showPrice,
    items: request.lines.flatMap(({ item }) =>
      item?.material ? [toPurchaseItemOption({ ...item.material, item }, showPrice)] : [],
    ),
    suppliers: request.lines.flatMap(({ supplier }) =>
      supplier ? [{ id: supplier.id, code: supplier.code, name: supplier.name }] : [],
    ),
  };
}
