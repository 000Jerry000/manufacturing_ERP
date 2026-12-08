"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveNotificationPoliciesAction } from "@/features/notifications/actions";
import { NOTIFICATION_CATEGORIES } from "@/features/notifications/schema";
import type { NotificationCategory } from "@/generated/prisma/enums";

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
  const [rows, setRows] = useState(policies);
  const [isPending, startTransition] = useTransition();
  const isDirty = rows.some((row, index) => choiceOf(row) !== choiceOf(policies[index]!));

  const save = () =>
    startTransition(async () => {
      const result = await saveNotificationPoliciesAction({ policies: rows });
      if (!result.ok) toast.error(result.error);
      else toast.success("会社全体の通知の設定を変更しました");
    });

  return (
    <div className="max-w-4xl rounded-lg border bg-card">
      <ul className="divide-y">
        {rows.map((row, index) => {
          const { label, description } = NOTIFICATION_CATEGORIES[row.category];
          return (
            <li key={row.category} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3 text-sm">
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
                <SelectTrigger className="w-72" aria-label={`${label}の通知`}>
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
        <div className="flex justify-end gap-2 border-t bg-muted/40 px-6 py-3">
          <Button variant="outline" disabled={!isDirty || isPending} onClick={() => setRows(policies)}>
            元に戻す
          </Button>
          <Button disabled={!isDirty || isPending} onClick={save}>
            {isPending && <Loader2 className="animate-spin" />}
            変更を保存
          </Button>
        </div>
      )}
    </div>
  );
}
