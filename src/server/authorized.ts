import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import type { Permission } from "@/lib/permissions";
import { type CurrentUser, getCurrentUser, getRequestOrigin } from "@/server/auth/session";
import { BusinessError, type ServiceContext } from "@/server/context";

type ActionOptions<Schema extends z.ZodType, Result> = {
  /** null はログイン中の利用者全員に許可する操作(自分の通知・パスワードなど) */
  permission: Permission | null;
  schema: Schema;
  /** 仮パスワードの変更操作だけ true にする */
  allowTemporaryPassword?: boolean;
  handler: (
    context: ServiceContext & { actor: CurrentUser },
    input: z.output<Schema>,
  ) => Promise<Result>;
};

/**
 * 更新系サーバーアクションの共通入口。
 * ログイン → 権限 → 入力検証 → 業務処理 の順に必ず通し、エラーを画面用の形に変換する。
 */
export function authorizedAction<Schema extends z.ZodType, Result>(
  options: ActionOptions<Schema, Result>,
) {
  return async (input: z.input<Schema>): Promise<ActionResult<Result>> => {
    try {
      const user = await getCurrentUser();
      if (!user) {
        return { ok: false, error: "ログインの有効期限が切れました。再度ログインしてください。" };
      }
      if (user.mustChangePassword && !options.allowTemporaryPassword) {
        return { ok: false, error: "先にパスワードを変更してください。" };
      }
      if (options.permission && !user.permissions.has(options.permission)) {
        return { ok: false, error: "この操作を行う権限がありません。" };
      }

      const parsed = options.schema.safeParse(input);
      if (!parsed.success) {
        const fieldErrors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          fieldErrors[issue.path.join(".")] ??= issue.message;
        }
        return { ok: false, error: "入力内容を確認してください。", fieldErrors };
      }

      const origin = await getRequestOrigin();
      return { ok: true, data: await options.handler({ actor: user, ...origin }, parsed.data) };
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof BusinessError) {
        return { ok: false, error: error.message, fieldErrors: error.fieldErrors };
      }
      console.error("サーバーアクションで予期しないエラーが発生しました", error);
      return {
        ok: false,
        error: "処理中にエラーが発生しました。時間をおいて再度お試しください。",
      };
    }
  };
}

/** CSV 出力などの Route Handler 用。権限を確認してから処理を実行する */
export function authorizedRoute(
  permission: Permission,
  handler: (context: ServiceContext & { actor: CurrentUser }, request: Request) => Promise<Response>,
) {
  return async (request: Request): Promise<Response> => {
    const user = await getCurrentUser();
    if (!user || user.mustChangePassword) {
      return new Response("ログインが必要です", { status: 401 });
    }
    if (!user.permissions.has(permission)) {
      return new Response("この操作を行う権限がありません", { status: 403 });
    }
    return handler({ actor: user, ...(await getRequestOrigin()) }, request);
  };
}
