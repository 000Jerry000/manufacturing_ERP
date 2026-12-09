"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { SaveBar } from "@/components/common/form-controls";
import { Panel } from "@/components/common/panel";
import { Checkbox } from "@/components/ui/checkbox";
import { saveNotificationPreferencesAction } from "@/features/notifications/actions";
import { NOTIFICATION_CATEGORIES } from "@/features/notifications/schema";
import type { NotificationCategory } from "@/generated/prisma/enums";
import { useSend } from "@/lib/use-send";

type Preference = { category: NotificationCategory; isEnabled: boolean; locked: "STOPPED" | "REQUIRED" | null };

const LOCKED_LABELS = { STOPPED: "会社の設定で停止中", REQUIRED: "必須の通知" };

/** 自分が受け取る通知を選ぶ。会社の設定で決まっている種類は変えられない */
export function PreferenceForm({ preferences }: { preferences: Preference[] }) {
  const send = useSend();
  const [rows, setRows] = useState(preferences);
  const [isPending, startTransition] = useTransition();
  const isDirty = rows.some((row, index) => row.isEnabled !== preferences[index]!.isEnabled);

  const save = () =>
    startTransition(async () => {
      const result = await send(saveNotificationPreferencesAction, {
        preferences: rows.filter((row) => !row.locked).map(({ category, isEnabled }) => ({ category, isEnabled })),
      });
      if (!result.ok) toast.error(result.error);
      else toast.success("通知の設定を変更しました");
    });

  return (
    <Panel className="max-w-3xl">
      <ul className="divide-y">
        {rows.map((row, index) => {
          const { label, description } = NOTIFICATION_CATEGORIES[row.category];
          return (
            <li key={row.category}>
              <label className="flex items-start gap-3 px-4 py-3.5 sm:px-6 text-sm has-enabled:cursor-pointer has-enabled:hover:bg-muted/60">
                <Checkbox
                  className="mt-0.5"
                  checked={row.isEnabled}
                  disabled={row.locked !== null || isPending}
                  onCheckedChange={(checked) =>
                    setRows(rows.map((item, at) => (at === index ? { ...item, isEnabled: checked === true } : item)))
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{description}</span>
                </span>
                {row.locked && <span className="shrink-0 text-xs text-muted-foreground">{LOCKED_LABELS[row.locked]}</span>}
              </label>
            </li>
          );
        })}
      </ul>
      <SaveBar isDirty={isDirty} isPending={isPending} onReset={() => setRows(preferences)} onSave={save} />
    </Panel>
  );
}
