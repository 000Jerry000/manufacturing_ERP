import "server-only";
import { toSalesCustomerOption } from "@/features/lookup/options";
import type { LookupOption, SalesCustomerOption } from "@/features/lookup/types";
import { db } from "@/server/db";

/** 登録画面の初期値に使う。呼び出し側で登録権限を確認してから使うこと */

export async function getSalesCustomerOption(id: string): Promise<SalesCustomerOption | null> {
  const row = await db.customer.findUnique({
    where: { id, isActive: true },
    include: { salesRep: { select: { id: true, code: true, name: true, retirementDate: true } } },
  });
  return row && toSalesCustomerOption(row);
}

/** ログイン中の利用者にひも付く社員 */
export async function getSalesRepOf(userId: string): Promise<LookupOption | null> {
  return db.employee.findFirst({
    where: { user: { id: userId }, retirementDate: null },
    select: { id: true, code: true, name: true },
  });
}
