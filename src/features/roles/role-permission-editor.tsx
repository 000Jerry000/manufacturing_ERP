"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { updateRolePermissionsAction } from "@/features/roles/actions";
import type { RoleCode } from "@/generated/prisma/enums";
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
import { cn } from "@/lib/utils";

type RoleRow = {
  code: RoleCode;
  name: string;
  description: string;
  activeUserCount: number;
  permissions: Permission[];
};

const ACTIONS = Object.keys(ACTION_LABELS) as PermissionAction[];

const NAV_ITEMS = NAV_GROUPS.flatMap((group) =>
  group.items.map(({ label, permission }) => ({
    group: group.label,
    label,
    module: permission.split(".")[0] as ModuleKey,
  })),
);

/** 左のメニューと同じ並びで表示する。同じ権限で開く画面が複数あるときは、最初の画面の行にまとめる */
const MODULE_GROUPS = NAV_GROUPS.map(({ label }) => ({
  label,
  modules: NAV_ITEMS.filter(
    (item, index) => item.group === label && NAV_ITEMS.findIndex(({ module }) => module === item.module) === index,
  ).map(({ module }) => ({
    module,
    otherScreens: NAV_ITEMS.filter((item) => item.module === module)
      .slice(1)
      .map((item) => item.label),
  })),
}));

export function RolePermissionEditor({ roles, canEdit }: { roles: RoleRow[]; canEdit: boolean }) {
  const [selectedCode, setSelectedCode] = useState<RoleCode>(roles[0]!.code);
  const selected = roles.find((role) => role.code === selectedCode)!;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[16rem_1fr]">
      <div className="rounded-lg border bg-card p-1.5">
        {roles.map((role) => (
          <button
            key={role.code}
            type="button"
            aria-pressed={role.code === selectedCode}
            onClick={() => setSelectedCode(role.code)}
            className={cn(
              "flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
              role.code === selectedCode && "bg-accent font-medium text-accent-foreground",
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
        canEdit={canEdit && selected.code !== "ADMIN"}
      />
    </div>
  );
}

function PermissionMatrix({ role, canEdit }: { role: RoleRow; canEdit: boolean }) {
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
      const result = await updateRolePermissionsAction({ code: role.code, permissions: [...granted] });
      if (!result.ok) toast.error(result.error);
      else toast.success(`「${role.name}」の権限を変更しました`);
    });

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="font-bold">{role.name}</h2>
          <p className="text-sm text-muted-foreground">
            {isAdmin ? "常にすべての権限を持つため、変更できません。" : role.description}
          </p>
        </div>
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
                  <TableCell>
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
