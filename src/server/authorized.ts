import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import type { Permission } from "@/lib/permissions";
import { type CurrentUser, getCurrentUser, getRequestOrigin } from "@/server/auth/session";
import { BusinessError, type ServiceContext } from "@/server/context";
import { isForeignKeyViolation } from "@/server/db";
import { UnsettledRequestError, runOnce } from "@/server/run-once";

type ActionOptions<Schema extends z.ZodType, Result> = {
  /**
   * 必要な権限。配列の場合は、いずれか 1 つがあればよい(複数の画面で使う選択肢の検索など)。
   * null はログイン中の利用者全員に許可する操作(自分の通知・パスワードなど)
   */
  permission: Permission | readonly Permission[] | null;
  schema: Schema;
  /** 仮パスワードの変更操作だけ true にする */
  allowTemporaryPassword?: boolean;
  handler: (
    context: ServiceContext & { actor: CurrentUser },
    input: z.output<Schema>,
  ) => Promise<Result>;
};

/** 画面が送信ごとに決める番号(lib/use-send.ts) */
const requestKey = z.uuid().optional();

function hasAny(user: CurrentUser, required: Permission | readonly Permission[]): boolean {
  return [required].flat().some((permission) => user.permissions.has(permission));
}

/**
 * 更新系サーバーアクションの共通入口。
 * ログイン → 権限 → 入力検証 → 業務処理 の順に必ず通し、エラーを画面用の形に変換する。
 * 画面が番号を付けて送ったときは、同じ番号の処理を 1 回だけ行う。
 */
export function authorizedAction<Schema extends z.ZodType, Result>(
  options: ActionOptions<Schema, Result>,
) {
  return async (input: z.input<Schema>, key?: string): Promise<ActionResult<Result>> => {
    try {
      const user = await getCurrentUser();
      if (!user) {
        return { ok: false, error: "ログインの有効期限が切れました。再度ログインしてください。" };
      }
      if (user.mustChangePassword && !options.allowTemporaryPassword) {
        return { ok: false, error: "先にパスワードを変更してください。" };
      }
      if (options.permission && !hasAny(user, options.permission)) {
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
      const run = () => options.handler({ actor: user, ...origin }, parsed.data);
      const once = requestKey.parse(key);
      return { ok: true, data: once ? await runOnce({ key: once, userId: user.id, content: input }, run) : await run() };
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof UnsettledRequestError) return { ok: false, error: error.message, isUnsettled: true };
      if (error instanceof BusinessError) {
        return { ok: false, error: error.message, fieldErrors: error.fieldErrors };
      }
      // 選択肢を表示してから保存するまでの間に、参照先が削除された場合
      if (isForeignKeyViolation(error)) {
        return {
          ok: false,
          error: "選択したデータが見つかりません。削除された可能性があるため、選び直してください。",
        };
      }
      console.error("サーバーアクションで予期しないエラーが発生しました", error);
      return {
        ok: false,
        error: "処理中にエラーが発生しました。時間をおいて再度お試しください。",
      };
    }
  };
}

/**
 * 業務データを更新するアクション。
 * 1 件の更新が在庫・進捗・残高など複数の画面に影響するため、成功したら全画面を最新にする。
 */
export function authorizedMutation<Schema extends z.ZodType, Result>(
  options: ActionOptions<Schema, Result>,
) {
  return authorizedAction({
    ...options,
    handler: async (context, input) => {
      const result = await options.handler(context, input);
      revalidatePath("/", "layout");
      return result;
    },
  });
}

type RouteContext = { params: Promise<Record<string, string>> };

/**
 * CSV や PDF を出力する Route Handler 用。権限を確認してから処理を実行する。
 * 権限を複数渡したときは、どれか 1 つがあれば実行する。出力できる範囲は、処理の中で確認すること
 */
export function authorizedRoute(
  permission: Permission | readonly Permission[],
  handler: (
    context: ServiceContext & { actor: CurrentUser },
    request: Request,
    params: Record<string, string>,
  ) => Promise<Response>,
) {
  return async (request: Request, route?: RouteContext): Promise<Response> => {
    const user = await getCurrentUser();
    if (!user || user.mustChangePassword) {
      return new Response("ログインが必要です", { status: 401 });
    }
    if (![permission].flat().some((name) => user.permissions.has(name))) {
      return new Response("この操作を行う権限がありません", { status: 403 });
    }
    try {
      const params = (await route?.params) ?? {};
      return await handler({ actor: user, ...(await getRequestOrigin()) }, request, params);
    } catch (error) {
      if (error instanceof BusinessError) return new Response(error.message, { status: 422 });
      throw error;
    }
  };
}
