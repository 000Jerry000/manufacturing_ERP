import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { Notice } from "@/components/common/notice";
import { listDefectOptions } from "@/features/categories/queries";
import { inheritedMeasurements, standardMeasurements, standardNotice } from "@/features/inspections/form-values";
import { InspectionForm } from "@/features/inspections/inspection-form";
import { getStandardFor, previousMeasurements } from "@/features/inspections/queries";
import { INSPECTION_TYPE_LABELS, type InspectionFormValues } from "@/features/inspections/schema";
import { findInspectionSubject } from "@/features/inspections/subject";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { getOwnEmployee } from "@/features/work-logs/queries";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査の登録" };

/** 初めて検査する品目での、検査項目の初期値 */
const DEFAULT_MEASUREMENTS: InspectionFormValues["measurements"] = [
  {
    standardItemId: "",
    name: "外観",
    lowerLimit: "",
    upperLimit: "",
    unit: "",
    measuredValue: "",
    judgement: "PASS",
    notes: "",
  },
];

export default async function NewInspectionPage({ searchParams }: PageProps<"/inspections/new">) {
  const user = await requirePermission("inspections.edit");
  const subject = await findInspectionSubject(await searchParams);
  if (!subject) redirect("/inspections/waiting");

  const { itemId, type, processId, available } = subject;
  const standard = await getStandardFor({ itemId, type, processId });
  const [previous, inspector, warehouses, defects] = await Promise.all([
    standard ? [] : previousMeasurements({ itemId, type, processId }),
    getOwnEmployee(user.id),
    listActiveWarehouses(),
    listDefectOptions(),
  ]);
  const sampleSize = standard?.sampleSize;

  return (
    <>
      <PageHeader
        title={`${INSPECTION_TYPE_LABELS[subject.type]}の登録`}
        description={subject.description}
        trail={[{ label: "品質検査", href: "/inspections" }]}
      />
      {!standard && (
        <Notice>
          この検査の基準は決まっていません。
          {previous.length > 0 && "前回の検査の項目を引き継いでいます。"}
          <Link
            href={`/inspection-standards/new?item=${itemId}&type=${type}${processId ? `&process=${processId}` : ""}`}
            className="ml-1 text-link hover:underline"
          >
            検査基準を登録する
          </Link>
        </Notice>
      )}
      <InspectionForm
        inspector={inspector}
        unit={subject.unit}
        available={available}
        defects={defects}
        standard={standard && standardNotice(standard)}
        warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
        cancelHref={subject.cancelHref}
        defaultValues={{
          type,
          targetId: subject.targetId,
          warehouseId: subject.warehouseId,
          inspectionDate: businessToday(),
          inspectorId: inspector?.id ?? "",
          standardId: standard?.id ?? "",
          // 抜取検査では、基準で決めた数から始める
          quantity: sampleSize && sampleSize.lt(available) ? sampleSize.toString() : available,
          notes: "",
          measurements: standard
            ? standardMeasurements(standard.items)
            : previous.length > 0
              ? inheritedMeasurements(previous)
              : DEFAULT_MEASUREMENTS,
          defects: [],
          rejectScope: "DEFECTS",
          disposition: "",
        }}
      />
    </>
  );
}
