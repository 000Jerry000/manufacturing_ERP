import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PdfLink({ href, children }: { href: string; children: string }) {
  return (
    <Button variant="outline" asChild>
      <a href={href} target="_blank" rel="noopener">
        <FileText />
        {children}
      </a>
    </Button>
  );
}
