"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AuditChanges } from "@/lib/audit";

type AuditChangesDialogProps = {
  summary: string;
  changes: AuditChanges;
  /** 監査ログの画面では、記録の ID や接続元なども表示する */
  facts?: { label: string; value: string }[];
};

export function AuditChangesDialog({ summary, changes, facts }: AuditChangesDialogProps) {
  const title = facts ? "記録の詳細" : "変更内容";
  const entries = Object.entries(changes);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="link" size="xs" className="-my-1">
          {facts ? "詳細" : "変更内容"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] space-y-4 overflow-y-auto">
          {facts && (
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              {facts.map(({ label, value }) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="break-all">{value || "–"}</dd>
                </div>
              ))}
            </dl>
          )}
          {entries.length > 0 && (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>項目</TableHead>
                    <TableHead>変更前</TableHead>
                    <TableHead>変更後</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map(([label, { before, after }]) => (
                    <TableRow key={label}>
                      <TableCell className="whitespace-normal">{label}</TableCell>
                      <TableCell className="whitespace-pre-wrap text-muted-foreground">{before || "(空欄)"}</TableCell>
                      <TableCell className="whitespace-pre-wrap">{after || "(空欄)"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
