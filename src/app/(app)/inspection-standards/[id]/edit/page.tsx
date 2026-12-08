import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { standardTarget } from "@/features/inspection-standards/columns";
import { getStandard } from "@/features/inspection-standards/queries";
import { StandardForm } from "@/features/inspection-standards/standard-form";
import { NOT_SELECTED } from "@/lib/fields";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査基準の改訂" };

export default async function ReviseInspectionStandardPage({ params }: PageProps<"/inspection-standards/[id]/edit">) {
  await requirePermission("inspections.edit");
  const standard = await findByRouteId(params, getStandard);
  const path = `/inspection-standards/${standard.id}`;
  if (standard.retiredAt) redirect(path);

  return (
    <>
      <PageHeader
        title={`検査基準の改訂(第${standard.revision + 1}版)`}
        description={`${standard.item.code} ${standard.item.name} / ${standardTarget(standard)}。いまの版は旧版として残し、これまでの検査の記録は変わりません。`}
        trail={[
          { label: "品質管理" },
          { label: "検査基準", href: "/inspection-standards" },
          { label: `${standard.item.code} 第${standard.revision}版`, href: path },
        ]}
      />
      <StandardForm
        revising={{ id: standard.id, version: standard.version }}
        item={standard.item}
        processes={[]}
        cancelHref={path}
        defaultValues={{
          itemId: standard.itemId,
          type: standard.type,
          processId: standard.processId ?? NOT_SELECTED,
          sampling: standard.sampling,
          sampleSize: standard.sampleSize?.toString() ?? "",
          allowedDefectRate: standard.allowedDefectRate.toString(),
          notes: "",
          items: standard.items.map((item) => ({
            name: item.name,
            method: item.method,
            lowerLimit: item.lowerLimit?.toString() ?? "",
            upperLimit: item.upperLimit?.toString() ?? "",
            unit: item.unit,
            criteria: item.criteria,
          })),
        }}
      />
    </>
  );
}
