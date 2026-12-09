import { inspectionSchema } from "@/features/inspections/schema";
import * as inspections from "@/features/inspections/service";
import { materialMovementSchema } from "@/features/production/material-schema";
import { moveMaterials } from "@/features/production/materials";
import { workLogSchema } from "@/features/work-logs/schema";
import * as work from "@/features/work-logs/service";
import { db } from "@/server/db";
import { contextFor } from "./actors";
import { employeeIdOf, materialWarehouse, planner, productWarehouse, releasedPlan, today, workSlot } from "./flows";

/** 製造現場の結合テストで使う、作業実績・部材・検査の登録 */

export const worker = await contextFor("worker");

/** 不良の分類の ID */
export const defectId = async (code: string) => (await db.defectCategory.findUniqueOrThrow({ where: { code } })).id;

export const orderOf = (id: string) =>
  db.productionOrder.findUniqueOrThrow({
    where: { id },
    include: {
      materials: { orderBy: { lineNumber: "asc" }, include: { item: true } },
      operations: { orderBy: { sequence: "asc" } },
    },
  });
export const workTarget = async (id: string) => {
  const { version } = await db.workLog.findUniqueOrThrow({ where: { id } });
  return { id, version };
};
export const inspectionTarget = async (id: string) => {
  const { version } = await db.inspection.findUniqueOrThrow({ where: { id } });
  return { id, version };
};

type Result = { good?: string; defect?: string; minutes?: number; complete?: boolean };

export const record = async (
  operationId: string,
  { good = "", defect = "", minutes = 60, complete = false }: Result,
  by = worker,
) =>
  work.recordWork(
    by,
    workLogSchema.parse({
      operationId,
      employeeId: "",
      workType: "RUN",
      ...(await workSlot(await employeeIdOf(by), minutes)),
      goodQuantity: good,
      defectQuantity: defect,
      defectCategoryId: defect ? await defectId("DIMENSION") : "",
      complete: complete ? "YES" : "NO",
      notes: "",
    }),
  );

export async function moveAll(orderId: string, direction: "ISSUE" | "RETURN", quantity?: string) {
  const order = await orderOf(orderId);
  await moveMaterials(
    worker,
    materialMovementSchema.parse({
      productionOrderId: orderId,
      direction,
      movedOn: today,
      lines: order.materials.map((line) => ({
        materialId: line.id,
        warehouseId: line.item.type === "MATERIAL" ? materialWarehouse.id : productWarehouse.id,
        issued: line.issuedQuantity.toString(),
        quantity: quantity ?? line.requiredQuantity.toString(),
      })),
    }),
  );
}

type InspectionOptions = {
  type: "RECEIVING" | "IN_PROCESS" | "FINAL";
  targetId: string;
  quantity: string;
  defect?: string;
  warehouseId?: string;
  /** 受入検査で、不合格品の扱い */
  disposition?: "RETURN_REPLACE" | "RETURN_REFUND" | "SCRAP";
  rejectScope?: "DEFECTS" | "LOT";
};

export async function createInspection({
  type,
  targetId,
  quantity,
  defect,
  warehouseId = "",
  disposition,
  rejectScope = "DEFECTS",
}: InspectionOptions) {
  return inspections.createInspection(
    worker,
    inspectionSchema.parse({
      type,
      targetId,
      warehouseId,
      inspectionDate: today,
      inspectorId: await employeeIdOf(worker),
      standardId: "",
      quantity,
      notes: "",
      measurements: [
        { standardItemId: "", name: "外径", lowerLimit: "19.98", upperLimit: "20.02", unit: "mm", measuredValue: "20.01", judgement: "PASS", notes: "" },
      ],
      defects: defect ? [{ defectCategoryId: await defectId("APPEARANCE"), quantity: defect, notes: "打痕" }] : [],
      disposition: disposition ?? "",
      rejectScope,
    }),
  );
}

/** 準備として、製造指示の発行から完成までを済ませる。材料の在庫は、先に用意しておく */
export async function make(itemId: string, quantity: string, salesOrderLineId = "") {
  const id = await releasedPlan(itemId, quantity, salesOrderLineId);
  await moveAll(id, "ISSUE");
  for (const operation of (await orderOf(id)).operations) await record(operation.id, { good: quantity, complete: true });
  const inspection = await createInspection({ type: "FINAL", targetId: id, quantity, warehouseId: productWarehouse.id });
  await approveInspection(inspection.id);
  return id;
}

export async function approveInspection(id: string) {
  await inspections.requestInspectionApproval(worker, await inspectionTarget(id));
  await inspections.approveInspection(planner, await inspectionTarget(id));
}
