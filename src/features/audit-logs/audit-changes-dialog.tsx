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

export function AuditChangesDialog({ summary, changes }: { summary: string; changes: AuditChanges }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="link" size="xs" className="-my-1">
          変更内容
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>変更内容</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>項目</TableHead>
                <TableHead>変更前</TableHead>
                <TableHead>変更後</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {Object.entries(changes).map(([label, { before, after }]) => (
                <TableRow key={label}>
                  <TableCell className="whitespace-normal">{label}</TableCell>
                  <TableCell className="whitespace-normal text-muted-foreground">
                    {before || "(空欄)"}
                  </TableCell>
                  <TableCell className="whitespace-normal">{after || "(空欄)"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
