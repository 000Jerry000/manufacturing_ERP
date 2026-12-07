import type { ReactNode } from "react";

export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-lg py-20 text-center">
      <h1 className="text-lg font-bold">{title}</h1>
      <div className="mt-2 space-y-6 text-sm text-muted-foreground">{children}</div>
    </div>
  );
}
