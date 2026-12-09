"use client";

import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { StatusBadge } from "@/components/common/status-badge";
import { UnsavedGuard } from "@/components/common/unsaved-guard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  createRoleAction,
  deleteRoleAction,
  updateRoleAction,
  updateRolePermissionsAction,
} from "@/features/roles/actions";
import { NO_COPY } from "@/features/roles/schema";
import { NAV_GROUPS } from "@/lib/navigation";
import {
  ACTION_LABELS,
  ALL_PERMISSIONS,
  GRANTABLE_PERMISSIONS,
  type ModuleKey,
  type Permission,
  type PermissionAction,
  moduleDefinition,
} from "@/lib/permissions";
import { useSend } from "@/lib/use-send";
import { cn } from "@/lib/utils";

type RoleRow = {
  id: string;
  version: number;
  code: string;
  name: string;
  description: string;
  sortOrder: number;
  isSystem: boolean;
  userCount: number;
  activeUserCount: number;
  permissions: Permission[];
};

const ACTIONS = Object.keys(ACTION_LABELS) as PermissionAction[];

/** 全員が開ける画面と、複数の権限のどれかで開ける画面は、権限の設定がないため並べない */
const NAV_ITEMS = NAV_GROUPS.flatMap((group) =>
  group.items.flatMap(({ label, permission }) =>
    typeof permission === "string"
      ? [{ group: group.label, label, module: permission.split(".")[0] as ModuleKey }]
      : [],
  ),
);

/** 左のメニューと同じ並びで表示する。同じ権限で開く画面が複数あるときは、最初の画面の行にまとめる */
const MODULE_GROUPS = NAV_GROUPS.map(({ label }) => ({
  label,
  modules: NAV_ITEMS.filter(
    (item, index) => item.group === label && NAV_ITEMS.findIndex(({ module }) => module === item.module) === index,
  ).map(({ module }) => ({
    module,
    otherScreens: NAV_ITEMS.filter(
      (item) => item.module === module && item.label !== moduleDefinition(module).label,
    ).map((item) => item.label),
  })),
}));

const fieldsOf = (role: Pick<RoleRow, "name" | "description" | "sortOrder">): ActionField[] => [
  { name: "name", label: "ロール名", required: true, defaultValue: role.name },
  { name: "description", label: "説明", defaultValue: role.description, hint: "利用者にロールを割り当てる画面に表示します" },
  { name: "sortOrder", label: "表示順", type: "decimal", required: true, defaultValue: String(role.sortOrder) },
];

type RolePermissionEditorProps = {
  roles: RoleRow[];
  canEdit: boolean;
  /** 最初に選ぶロール */
  initialCode: string;
};

export function RolePermissionEditor({ roles, canEdit, initialCode }: RolePermissionEditorProps) {
  const [selectedCode, setSelectedCode] = useState(initialCode);
  // 選んでいたロールを削除したときは、先頭に戻す
  const selected = roles.find((role) => role.code === selectedCode) ?? roles[0]!;

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="rounded-lg border bg-card shadow-panel p-1.5">
        {canEdit && (
          <div className="mb-1.5 border-b px-1.5 pt-1 pb-2.5">
            <ActionButton
              action={createRoleAction}
              input={{}}
              size="sm"
              success="ロールを登録しました"
              dialog={{
                title: "ロールの登録",
                description: "登録したあとで、権限を選び直せます。",
                confirmLabel: "登録する",
                fields: [
                  {
                    name: "code",
                    label: "コード",
                    required: true,
                    hint: "英字で始まる英数字と「_」。登録後は変更できません。例: QUALITY",
                  },
                  ...fieldsOf({ name: "", description: "", sortOrder: 100 }),
                  {
                    name: "copyFrom",
                    label: "権限の元にするロール",
                    type: "select",
                    defaultValue: NO_COPY,
                    options: [
                      { value: NO_COPY, label: "なし(権限のない状態から始める)" },
                      ...roles.filter((role) => role.code !== "ADMIN").map((role) => ({ value: role.code, label: role.name })),
                    ],
                  },
                ],
              }}
            >
              <Plus />
              ロールを登録
            </ActionButton>
          </div>
        )}
        {roles.map((role) => (
          <button
            key={role.code}
            type="button"
            aria-pressed={role.code === selected.code}
            onClick={() => setSelectedCode(role.code)}
            className={cn(
              "flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
              role.code === selected.code && "bg-accent font-medium text-accent-foreground",
            )}
          >
            {role.name}
            <span className="text-xs text-muted-foreground tabular-nums">{role.activeUserCount}名</span>
          </button>
        ))}
      </div>
      {/* 保存後に届いた最新の内容から編集を始められるよう、内容が変わったら作り直す */}
      <PermissionMatrix
        key={`${selected.code}:${selected.permissions.toSorted().join()}`}
        role={selected}
        canManage={canEdit}
        canEdit={canEdit && selected.code !== "ADMIN"}
      />
    </div>
  );
}

function PermissionMatrix({ role, canEdit, canManage }: { role: RoleRow; canEdit: boolean; canManage: boolean }) {
  const send = useSend();
  const isAdmin = role.code === "ADMIN";
  const initial = new Set<Permission>(isAdmin ? ALL_PERMISSIONS : role.permissions);
  const [granted, setGranted] = useState<ReadonlySet<Permission>>(initial);
  const [isPending, startTransition] = useTransition();
  const changedCount = ALL_PERMISSIONS.filter((p) => granted.has(p) !== initial.has(p)).length;

  const toggle = (module: ModuleKey, action: PermissionAction, checked: boolean) => {
    const next = new Set(granted);
    const permission = (name: PermissionAction) => `${module}.${name}` as Permission;
    if (checked) {
      next.add(permission(action));
      next.add(permission("view"));
    } else {
      next.delete(permission(action));
      // 参照できない機能の登録や承認はできないため、まとめて外す
      if (action === "view") ACTIONS.forEach((name) => next.delete(permission(name)));
    }
    setGranted(next);
  };

  const save = () =>
    startTransition(async () => {
      const result = await send(updateRolePermissionsAction, { code: role.code, permissions: [...granted] });
      if (!result.ok) toast.error(result.error);
      else toast.success(`「${role.name}」の権限を変更しました`);
    });

  return (
    <div className="rounded-lg border bg-card shadow-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="flex items-center gap-2 font-bold">
            {role.name}
            <span className="text-xs font-normal text-muted-foreground">{role.code}</span>
            {!role.isSystem && <StatusBadge tone="info">追加したロール</StatusBadge>}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isAdmin ? "常にすべての権限を持つため、権限は変更できません。" : role.description}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              action={updateRoleAction}
              input={{ id: role.id, version: role.version }}
              success="ロールの登録内容を変更しました"
              dialog={{ title: `「${role.name}」の変更`, confirmLabel: "変更を保存", fields: fieldsOf(role) }}
            >
              <Pencil />
              名前を変更
            </ActionButton>
            {!role.isSystem && (
              <ActionButton
                action={deleteRoleAction}
                input={{ id: role.id }}
                success="ロールを削除しました"
                dialog={{
                  title: `ロール「${role.name}」を削除しますか?`,
                  description:
                    role.userCount > 0
                      ? `このロールを割り当てた利用者が${role.userCount}名いるため、先にほかのロールに変えてください。`
                      : "元に戻すことはできません。",
                  confirmLabel: "削除する",
                  destructive: true,
                }}
              >
                <Trash2 />
                削除
              </ActionButton>
            )}
          </div>
        )}
        {canEdit && (
          <div className="flex items-center gap-2">
            {changedCount > 0 && (
              <span className="text-sm text-muted-foreground">未保存の変更 {changedCount} 件</span>
            )}
            <Button
              variant="outline"
              disabled={changedCount === 0 || isPending}
              onClick={() => setGranted(initial)}
            >
              元に戻す
            </Button>
            <Button disabled={changedCount === 0 || isPending} onClick={save}>
              {isPending && <Loader2 className="animate-spin" />}
              変更を保存
            </Button>
          </div>
        )}
      </div>
      <UnsavedGuard when={changedCount > 0 && !isPending} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-40 min-w-40">業務</TableHead>
            <TableHead>機能</TableHead>
            {ACTIONS.map((action) => (
              <TableHead key={action} className="w-28 text-center">
                {ACTION_LABELS[action]}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {MODULE_GROUPS.flatMap((group) =>
            group.modules.map(({ module, otherScreens }, index) => {
              const definition = moduleDefinition(module);
              return (
                <TableRow key={module}>
                  {index === 0 && (
                    <TableCell
                      rowSpan={group.modules.length}
                      className="border-r bg-card align-top text-muted-foreground"
                    >
                      {group.label}
                    </TableCell>
                  )}
                  <TableCell className="pl-(--cell-x)!">
                    {definition.label}
                    {otherScreens.length > 0 && (
                      <span className="ml-2 text-xs text-muted-foreground">{otherScreens.join("、")}を含む</span>
                    )}
                  </TableCell>
                  {ACTIONS.map((action) => {
                    const permission = `${module}.${action}` as Permission;
                    if (!definition.actions.includes(action)) {
                      return (
                        <TableCell key={action} className="text-center text-muted-foreground">
                          <span aria-label="対象外">–</span>
                        </TableCell>
                      );
                    }
                    if (!isAdmin && !GRANTABLE_PERMISSIONS.includes(permission)) {
                      return (
                        <TableCell key={action} className="text-center text-xs text-muted-foreground">
                          管理者のみ
                        </TableCell>
                      );
                    }
                    return (
                      <TableCell key={action} className="text-center">
                        <Checkbox
                          className="mx-auto"
                          aria-label={`${definition.label}の${ACTION_LABELS[action]}`}
                          checked={granted.has(permission)}
                          disabled={!canEdit || isPending}
                          onCheckedChange={(checked) => toggle(module, action, checked === true)}
                        />
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            }),
          )}
        </TableBody>
      </Table>
    </div>
  );
}
