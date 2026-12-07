import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { toMeasurementValues } from "@/features/inspections/form-values";
import { InspectionForm } from "@/features/inspections/inspection-form";
import { previousMeasurements } from "@/features/inspections/queries";
import { INSPECTION_TYPE_LABELS, type InspectionFormValues } from "@/features/inspections/schema";
import { findInspectionSubject } from "@/features/inspections/subject";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { getOwnEmployee } from "@/features/work-logs/queries";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査の登録" };

/** 初めて検査する品目での、検査項目の初期値 */
const DEFAULT_MEASUREMENTS: InspectionFormValues["measurements"] = [
  { name: "外観", lowerLimit: "", upperLimit: "", unit: "", measuredValue: "", judgement: "PASS", notes: "" },
];

export default async function NewInspectionPage({ searchParams }: PageProps<"/inspections/new">) {
  const user = await requirePermission("inspections.edit");
  const subject = await findInspectionSubject(await searchParams);
  if (!subject) redirect("/inspections/waiting");

  const previous = await previousMeasurements(subject.itemId, subject.type, subject.operationId);
  const inspector = await getOwnEmployee(user.id);
  const warehouses = await listActiveWarehouses();

  return (
    <>
      <PageHeader
        title={`${INSPECTION_TYPE_LABELS[subject.type]}の登録`}
        description={subject.description}
        trail={[{ label: "生産管理" }, { label: "品質検査", href: "/inspections" }]}
      />
      <InspectionForm
        inspector={inspector}
        unit={subject.unit}
        available={subject.available}
        warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
        cancelHref={subject.cancelHref}
        defaultValues={{
          type: subject.type,
          targetId: subject.targetId,
          warehouseId: subject.warehouseId,
          inspectionDate: businessToday(),
          inspectorId: inspector?.id ?? "",
          quantity: subject.available,
          notes: "",
          measurements:
            previous.length > 0
              ? previous.map((line) => toMeasurementValues(line, { keepResult: false }))
              : DEFAULT_MEASUREMENTS,
          defects: [],
        }}
      />
    </>
  );
}
