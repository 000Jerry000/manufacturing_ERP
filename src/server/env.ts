import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL を設定してください"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET は 32 文字以上で設定してください"),
  BETTER_AUTH_URL: z.url("BETTER_AUTH_URL に公開 URL を設定してください"),
  SHOW_DEMO_ACCOUNTS: z
    .enum(["true", "false", ""])
    .optional()
    .transform((value) => value === "true"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // 値そのものは出力しない
  const details = parsed.error.issues.map((issue) => `- ${issue.path.join(".")}: ${issue.message}`);
  throw new Error(`環境変数の設定に誤りがあります(.env.example を参照)\n${details.join("\n")}`);
}

export const env = parsed.data;
