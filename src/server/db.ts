import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { env } from "@/server/env";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
    // 締め処理や棚卸の承認は、1 つのトランザクションで多くの行を更新するため、既定の 5 秒より長くする
    transactionOptions: { maxWait: 10_000, timeout: 30_000 },
  });
}

/** 開発時のホットリロードで接続が増え続けないよう、プロセス内で 1 つを使い回す */
export const db = globalForPrisma.prisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

/** トランザクション内外のどちらでも受け取れるクライアント */
export type DbClient = PrismaClient | Prisma.TransactionClient;

/** 参照されているデータを削除しようとした場合など */
export function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
