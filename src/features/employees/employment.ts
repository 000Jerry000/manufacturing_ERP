import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";

/** 担当者として選べる、在籍中の社員であること。退職日が先の社員は、その日まで選べる */
export async function assertEmployed(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  employeeId: string,
  /** エラーを表示する入力欄 */
  field: string,
) {
  const employee = await tx.employee.findUnique({ where: { id: employeeId } });
  if (!employee || (employee.retirementDate && employee.retirementDate < fromIsoDate(businessToday(nowOf(context))))) {
    const message = "在籍中の社員を選択してください。";
    throw new BusinessError(message, { [field]: message });
  }
  return employee;
}
