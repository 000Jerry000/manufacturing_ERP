import { db } from "@/server/db";

export { contextFor } from "../../prisma/seed/actors";

export const customerByCode = (code: string) => db.customer.findUniqueOrThrow({ where: { code } });
export const itemByCode = (code: string) => db.item.findUniqueOrThrow({ where: { code } });
