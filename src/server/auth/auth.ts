import "server-only";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { writeAudit } from "@/server/audit";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { originFromHeaders } from "@/server/request-origin";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/password-policy";

export const ACCOUNT_DISABLED_CODE = "ACCOUNT_DISABLED";

export const auth = betterAuth({
  appName: "Manufacturing ERP Pro",
  baseURL: env.APP_URL,
  // Vercel では、本番のドメインのほか、デプロイごとの URL からもログインできるようにする
  trustedOrigins: env.TRUSTED_ORIGINS,
  secret: env.BETTER_AUTH_SECRET,
  telemetry: { enabled: false },
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    // 利用者の登録はシステム管理者が行う
    disableSignUp: true,
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
  },
  session: {
    // 1 日の勤務時間を想定し、延長せず 12 時間で失効させる
    expiresIn: 60 * 60 * 12,
    disableSessionRefresh: true,
  },
  rateLimit: {
    enabled: process.env.NODE_ENV === "production",
    storage: "database",
    customRules: {
      // 回数は「60 秒間ログインが途切れる」まで累積し、成功も数える。同一拠点の社員は
      // 同じ IP アドレスになるため、始業時に全員(約 20 名)が続けてログインできる値にする
      "/sign-in/email": { window: 60, max: 40 },
    },
  },
  advanced: {
    cookiePrefix: "erp",
    database: { generateId: false },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await db.user.findUnique({
            where: { id: session.userId },
            select: { isActive: true },
          });
          if (!user?.isActive) {
            throw new APIError("FORBIDDEN", {
              code: ACCOUNT_DISABLED_CODE,
              message: "Account is disabled",
            });
          }
        },
        after: async (session, context) => {
          await db.$transaction(async (tx) => {
            const user = await tx.user.update({
              where: { id: session.userId },
              data: { lastLoginAt: new Date() },
              select: { id: true, name: true },
            });
            await writeAudit(
              tx,
              {
                actor: { ...user, isAdmin: false, permissions: new Set() },
                // session.ipAddress は回数制限用に IPv6 の下位が丸められているため使わない
                ...originFromHeaders(context?.headers),
              },
              {
                action: "LOGIN",
                entityType: "user",
                entityId: user.id,
                entityLabel: user.name,
                summary: "ログインしました",
              },
            );
          });
        },
      },
    },
  },
  // サーバーアクションから Cookie を更新するため、必ず最後に置く
  plugins: [nextCookies()],
});
