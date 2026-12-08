"use client";

import { Loader2 } from "lucide-react";
import { type ReactNode, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ActionResult } from "@/lib/action-result";
import type { BulkResult, BulkTarget } from "@/lib/bulk";
import { useSend } from "@/lib/use-send";

export type BulkActionItem = {
  /** 「承認」「使用停止」など、動作の名前 */
  label: string;
  icon?: ReactNode;
  action: (input: { targets: BulkTarget[] }) => Promise<ActionResult<BulkResult>>;
  description: string;
  destructive?: boolean;
  /** 行のキーごとの対象。この操作の対象にならない行は含めない */
  targets: Record<string, BulkTarget & { name: string }>;
};

type BulkActionButtonProps = {
  item: BulkActionItem;
  /** 選択している行のキー */
  selected: readonly string[];
  /** 終わったあとも選択しておく行のキー(処理できなかった行) */
  onDone: (remaining: string[]) => void;
};

const SHOWN = 8;

/** 選択した行をまとめて処理するボタン。対象を確認してから行い、処理できなかった行は理由を示す */
export function BulkActionButton({ item, selected, onDone }: BulkActionButtonProps) {
  const send = useSend();
  const [open, setOpen] = useState(false);
  const [failures, setFailures] = useState<{ name: string; error: string }[]>([]);
  const [isPending, startTransition] = useTransition();
  const keys = selected.filter((key) => item.targets[key]);
  const targets = keys.map((key) => item.targets[key]!);
  const excluded = selected.length - targets.length;

  const run = () =>
    startTransition(async () => {
      const result = await send(item.action, { targets: targets.map(({ id, version }) => ({ id, version })) });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { succeeded, failures: failed } = result.data;
      if (succeeded > 0) toast.success(`${succeeded}件を${item.label}しました`);
      const failedIds = new Map(failed.map(({ id, error }) => [id, error]));
      setFailures(targets.filter(({ id }) => failedIds.has(id)).map(({ id, name }) => ({ name, error: failedIds.get(id)! })));
      onDone(keys.filter((key) => failedIds.has(item.targets[key]!.id)));
      if (failed.length === 0) setOpen(false);
    });

  return (
    <>
      <Button
        size="sm"
        variant={item.destructive ? "outline" : "default"}
        disabled={targets.length === 0}
        title={targets.length === 0 ? `選択した行に、${item.label}できるものがありません` : undefined}
        onClick={() => {
          setFailures([]);
          setOpen(true);
        }}
      >
        {item.icon}
        {item.label}
        {targets.length > 0 && `(${targets.length}件)`}
      </Button>
      <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
        <DialogContent className="sm:max-w-lg">
          {failures.length > 0 ? (
            <>
              <DialogHeader>
                <DialogTitle>{failures.length}件を処理できませんでした</DialogTitle>
                <DialogDescription>理由を確認してください。処理できなかった行は、選択したままにしています。</DialogDescription>
              </DialogHeader>
              <ul className="max-h-72 divide-y overflow-y-auto rounded-md border text-[13px]">
                {failures.map(({ name, error }) => (
                  <li key={name} className="px-3 py-2">
                    <span className="font-medium">{name}</span>
                    <span className="block text-danger">{error}</span>
                  </li>
                ))}
              </ul>
              <DialogFooter>
                <Button onClick={() => setOpen(false)}>閉じる</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>
                  {targets.length}件をまとめて{item.label}しますか?
                </DialogTitle>
                <DialogDescription>
                  {item.description}
                  {excluded > 0 && `選択した行のうち${excluded}件は、${item.label}できる状態ではないため処理しません。`}
                </DialogDescription>
              </DialogHeader>
              <ul className="max-h-72 divide-y overflow-y-auto rounded-md border text-[13px]">
                {targets.slice(0, SHOWN).map(({ id, name }) => (
                  <li key={id} className="px-3 py-1.5">
                    {name}
                  </li>
                ))}
                {targets.length > SHOWN && (
                  <li className="px-3 py-1.5 text-muted-foreground">ほか{targets.length - SHOWN}件</li>
                )}
              </ul>
              <DialogFooter>
                <Button variant="outline" disabled={isPending} onClick={() => setOpen(false)}>
                  キャンセル
                </Button>
                <Button variant={item.destructive ? "destructive" : "default"} disabled={isPending} onClick={run}>
                  {isPending && <Loader2 className="animate-spin" />}
                  {item.label}する
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
