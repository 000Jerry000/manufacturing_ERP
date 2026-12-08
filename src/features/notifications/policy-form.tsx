"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { SaveBar } from "@/components/common/form-controls";
import { Panel } from "@/components/common/panel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveNotificationPoliciesAction } from "@/features/notifications/actions";
import { NOTIFICATION_CATEGORIES } from "@/features/notifications/schema";
import type { NotificationCategory } from "@/generated/prisma/enums";
import { useSend } from "@/lib/use-send";

type Policy = { category: NotificationCategory; isEnabled: boolean; isRequired: boolean };

const CHOICES = {
  REQUIRED: { label: "通知する(必須)", isEnabled: true, isRequired: true },
  OPTIONAL: { label: "通知する(利用者が止められる)", isEnabled: true, isRequired: false },
  STOPPED: { label: "通知しない", isEnabled: false, isRequired: false },
} as const;

type Choice = keyof typeof CHOICES;

const choiceOf = ({ isEnabled, isRequired }: Policy): Choice =>
  !isEnabled ? "STOPPED" : isRequired ? "REQUIRED" : "OPTIONAL";

/** 会社全体で、どの種類の通知を送るかを決める */
export function PolicyForm({ policies, canEdit }: { policies: Policy[]; canEdit: boolean }) {
  const send = useSend();
  const [rows, setRows] = useState(policies);
  const [isPending, startTransition] = useTransition();
  const isDirty = rows.some((row, index) => choiceOf(row) !== choiceOf(policies[index]!));

  const save = () =>
    startTransition(async () => {
      const result = await send(saveNotificationPoliciesAction, { policies: rows });
      if (!result.ok) toast.error(result.error);
      else toast.success("会社全体の通知の設定を変更しました");
    });

  return (
    <Panel className="max-w-4xl">
      <ul className="divide-y">
        {rows.map((row, index) => {
          const { label, description } = NOTIFICATION_CATEGORIES[row.category];
          return (
            <li key={row.category} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm sm:px-6">
              <span className="min-w-56 flex-1">
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{description}</span>
              </span>
              <Select
                value={choiceOf(row)}
                disabled={!canEdit || isPending}
                onValueChange={(value) => {
                  const { isEnabled, isRequired } = CHOICES[value as Choice];
                  setRows(rows.map((item, at) => (at === index ? { ...item, isEnabled, isRequired } : item)));
                }}
              >
                <SelectTrigger className="w-72 max-sm:w-full" aria-label={`${label}の通知`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(CHOICES).map(([value, choice]) => (
                    <SelectItem key={value} value={value}>
                      {choice.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <SaveBar isDirty={isDirty} isPending={isPending} onReset={() => setRows(policies)} onSave={save} />
      )}
    </Panel>
  );
}
