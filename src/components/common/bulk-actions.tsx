import { Ban, Check, RotateCcw } from "lucide-react";
import type { BulkAction } from "@/components/common/data-list";
import type { Permission } from "@/lib/permissions";
import type { CurrentUser } from "@/server/auth/session";

type Versioned = { id: string; version: number };
type Requested = Versioned & { status: string; requestedById: string | null };

/** 承認待ちの伝票をまとめて承認する。自分が申請したものは対象にしない(システム管理者を除く) */
export function bulkApproval<Row extends Requested>(
  user: CurrentUser,
  permission: Permission,
  { action, description }: Pick<BulkAction<Row>, "action" | "description">,
): BulkAction<Row> | false {
  return (
    user.permissions.has(permission) && {
      label: "承認",
      icon: <Check />,
      action,
      description,
      target: ({ id, version, status, requestedById }) =>
        status === "PENDING" && (user.isAdmin || requestedById !== user.id) ? { id, version } : null,
    }
  );
}

type Master = Versioned & { isActive: boolean };
type ActionOf = BulkAction<never>["action"];

/** マスタをまとめて停止、または再開する。製品と材料は、共通の品目(item)の状態を変える */
export function bulkActivation<Row extends Master | { item: Master }>(
  canEdit: boolean,
  actions: { stop: ActionOf; resume: ActionOf },
): (BulkAction<Row> | false)[] {
  const target = (isActive: boolean) => (row: Row) => {
    const master: Master = "item" in row ? row.item : row;
    return master.isActive === isActive ? { id: master.id, version: master.version } : null;
  };
  return [
    canEdit && {
      label: "停止",
      icon: <Ban />,
      action: actions.stop,
      description: "登録画面の選択肢に表示されなくなります。これまでの記録は変わりません。",
      destructive: true,
      target: target(true),
    },
    canEdit && {
      label: "再開",
      icon: <RotateCcw />,
      action: actions.resume,
      description: "登録画面の選択肢に、再び表示されるようになります。",
      target: target(false),
    },
  ];
}
