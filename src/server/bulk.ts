import "server-only";
import { type BulkResult, type BulkTarget, bulkTargets } from "@/lib/bulk";
import type { Permission } from "@/lib/permissions";
import type { CurrentUser } from "@/server/auth/session";
import { BusinessError, type ServiceContext } from "@/server/context";

type Context = ServiceContext & { actor: CurrentUser };

/**
 * 1 件ずつ行う処理を、一覧で選んだ行に続けて行う。authorizedMutation に渡して使う。
 * 1 件ごとに別のトランザクションなので、業務ルールに合わないものがあっても、ほかの行の処理は完了する。
 * 権限、申請した本人かどうか、版の確認と監査ログは、1 件ずつの操作と同じ処理を通す。
 */
export function bulk(permission: Permission, run: (context: Context, target: BulkTarget) => Promise<unknown>) {
  return {
    permission,
    schema: bulkTargets,
    handler: async (context: Context, { targets }: { targets: BulkTarget[] }): Promise<BulkResult> => {
      const failures: BulkResult["failures"] = [];
      for (const target of targets) {
        try {
          await run(context, target);
        } catch (error) {
          const isExpected = error instanceof BusinessError;
          if (!isExpected) console.error("まとめての処理で予期しないエラーが発生しました", error);
          failures.push({ id: target.id, error: isExpected ? error.message : "処理中にエラーが発生しました。" });
        }
      }
      return { succeeded: targets.length - failures.length, failures };
    },
  };
}
