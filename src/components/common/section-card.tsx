import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type SectionCardProps = { title: string; description?: string; aside?: ReactNode; children: ReactNode };

/** グラフなどを入れる、見出し付きの枠 */
export function SectionCard({ title, description, aside, children }: SectionCardProps) {
  return (
    <Card className="min-w-0">
      <CardHeader className="flex items-start justify-between gap-3">
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
        </div>
        {aside}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
