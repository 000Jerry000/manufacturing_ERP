import type { Metadata } from "next";
import { MasterActions } from "@/components/common/master-actions";
import { PageHeader } from "@/components/common/page-header";
import { removeProcessAction, setProcessActiveAction } from "@/features/processes/actions";
import { ProcessForm } from "@/features/processes/process-form";
import { getProcess } from "@/features/processes/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "工程の編集" };

export default async function EditProcessPage({ params }: PageProps<"/process-master/[id]/edit">) {
  await requirePermission("processes.edit");
  const process = await findByRouteId(params, getProcess);
  return (
    <>
      <PageHeader
        title="工程の編集"
        description={`${process.code} ${process.name}`}
        trail={[{ label: "マスタ管理" }, { label: "工程マスタ", href: "/process-master" }]}
        actions={
          <MasterActions
            id={process.id}
            name={process.name}
            isActive={process.isActive}
            basePath="/process-master"
            hideEdit
            stopLabel="使用停止"
            stopDescription="製品の工程に新しく追加できなくなります。登録済みの製造指示には影響しません。"
            setActive={setProcessActiveAction}
            remove={removeProcessAction}
          />
        }
      />
      <ProcessForm
        editing={{ id: process.id, version: process.version }}
        supplier={process.supplier}
        defaultValues={{
          code: process.code,
          name: process.name,
          type: process.isOutsourced ? "OUTSOURCED" : "INTERNAL",
          supplierId: process.supplierId ?? "",
          laborRate: process.laborRate.toString(),
          overheadRate: process.overheadRate.toString(),
          dailyCapacityMinutes: String(process.dailyCapacityMinutes),
          sortOrder: String(process.sortOrder),
          notes: process.notes,
        }}
      />
    </>
  );
}
