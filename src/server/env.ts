import "server-only";
import { z } from "zod";
import { resolveAppUrl } from "@/server/app-url";

const optional = z.string().optional();

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL を設定してください"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET は 32 文字以上で設定してください"),
  // Vercel では、未設定なら Vercel の URL を使う(app-url.ts を参照)
  BETTER_AUTH_URL: z.union([z.literal(""), z.url("BETTER_AUTH_URL に公開 URL を設定してください")]).optional(),
  SHOW_DEMO_ACCOUNTS: z
    .enum(["true", "false", ""])
    .optional()
    .transform((value) => value === "true"),
  // デモアカウントのパスワード。SHOW_DEMO_ACCOUNTS が true のときだけ、ログイン画面で選んだときに入れる
  DEMO_USER_PASSWORD: optional,
  // 期限の警告(/api/cron/alerts)を呼び出すための合言葉。未設定なら、その URL を使えない
  CRON_SECRET: z.union([z.literal(""), z.string().min(16, "CRON_SECRET は 16 文字以上で設定してください")]).optional(),
  VERCEL_ENV: optional,
  VERCEL_PROJECT_PRODUCTION_URL: optional,
  VERCEL_BRANCH_URL: optional,
  VERCEL_URL: optional,
});

function loadEnvironment() {
  const parsed = schema.safeParse(process.env);
  const issues = parsed.success
    ? []
    : parsed.error.issues.map((issue) => `- ${issue.path.join(".")}: ${issue.message}`);
  const app = parsed.success ? resolveAppUrl(parsed.data) : null;
  if (app && !app.baseUrl) issues.push("- BETTER_AUTH_URL: 公開 URL を設定してください");
  if (!parsed.success || !app?.baseUrl) {
    // 値そのものは出力しない
    throw new Error(`環境変数の設定に誤りがあります(.env.example を参照)\n${issues.join("\n")}`);
  }
  const { DATABASE_URL, BETTER_AUTH_SECRET, SHOW_DEMO_ACCOUNTS, DEMO_USER_PASSWORD, CRON_SECRET } = parsed.data;
  return {
    DATABASE_URL,
    BETTER_AUTH_SECRET,
    SHOW_DEMO_ACCOUNTS,
    /** ログイン画面に入れるデモアカウントのパスワード。デモアカウントを出さないとき、または未設定なら null */
    DEMO_LOGIN_PASSWORD: (SHOW_DEMO_ACCOUNTS && DEMO_USER_PASSWORD) || null,
    /** 未設定なら null */
    CRON_SECRET: CRON_SECRET || null,
    /** ログインに使う公開 URL */
    APP_URL: app.baseUrl,
    /** ログインを受け付ける接続元 */
    TRUSTED_ORIGINS: app.trustedOrigins,
  };
}

export const env = loadEnvironment();
