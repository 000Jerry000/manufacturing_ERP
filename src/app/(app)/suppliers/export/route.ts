import { SUPPLIER_COLUMNS } from "@/features/suppliers/columns";
import { listSuppliersForExport } from "@/features/suppliers/queries";
import { supplierListSchema } from "@/features/suppliers/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportCsv } from "@/server/csv-export";

export const GET = authorizedRoute("suppliers.view", async (context, request) =>
  exportCsv(context, {
    entityType: "supplier",
    title: "仕入先一覧",
    columns: SUPPLIER_COLUMNS,
    rows: await listSuppliersForExport(supplierListSchema.parse(searchParamsOf(request))),
  }),
);
