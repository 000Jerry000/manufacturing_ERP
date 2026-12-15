import "server-only";
import type { StepInput } from "@/features/process-steps/schema";
import type { Prisma } from "@/generated/prisma/client";
import { BusinessError } from "@/server/context";

type UsedStep = { processId: string; supplierId: string | null };

/**
 * 入力した工程の、工程マスタと外注先を確かめて読み込む。
 * 登録したあとに使用停止になったものは、その伝票で既に使っている場合だけ残せる。
 */
export async function loadStepProcesses(
  tx: Prisma.TransactionClient,
  steps: StepInput[],
  /** 入力欄の場所と、メッセージの前に付ける言葉(「2行目の」など) */
  { path, prefix = "", used = [] }: { path: string; prefix?: string; used?: UsedStep[] },
) {
  const [processes, suppliers] = await Promise.all([
    tx.process.findMany({ where: { id: { in: steps.map((step) => step.processId) } } }),
    tx.supplier.findMany({ where: { id: { in: steps.flatMap((step) => step.supplierId ?? []) } } }),
  ]);
  return steps.map((step, index) => {
    const fail = (key: string, message: string): never => {
      throw new BusinessError(`${prefix}工程${index + 1}: ${message}。`, { [`${path}.${index}.${key}`]: message });
    };
    const process = processes.find((row) => row.id === step.processId);
    const isUsable = process && (process.isActive || used.some((row) => row.processId === process.id));
    if (!isUsable) return fail("processId", "使用中の工程を選択してください");
    const supplier = suppliers.find((row) => row.id === step.supplierId);
    if (step.supplierId && !(supplier?.isActive || used.some((row) => row.supplierId === step.supplierId))) {
      return fail("supplierId", "取引中の外注先を選択してください");
    }
    return process;
  });
}
