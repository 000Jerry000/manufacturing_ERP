import type { Permission } from "@/lib/permissions";

/** 操作者。権限はロールから展開済み */
export type Actor = {
  id: string;
  name: string;
  isAdmin: boolean;
  permissions: ReadonlySet<Permission>;
};

/** 業務サービスに渡す実行文脈。actor が null の場合はシステム処理(初期データ登録など) */
export type ServiceContext = {
  actor: Actor | null;
  ipAddress: string | null;
  userAgent: string | null;
  /** 処理した日時。初期データとして過去の取引を再現するときだけ指定する */
  now?: Date;
};

export const nowOf = (context: ServiceContext) => context.now ?? new Date();

export const SYSTEM_CONTEXT: ServiceContext = { actor: null, ipAddress: null, userAgent: null };

/** 利用者にそのまま見せてよい業務エラー。それ以外の例外は画面に内容を出さない */
export class BusinessError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "BusinessError";
  }
}
