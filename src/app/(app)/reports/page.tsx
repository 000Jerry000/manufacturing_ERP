import { FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { REPORTS, REPORT_GROUPS, allowedReports } from "@/features/reports/reports";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "帳票" };

const groups = Object.entries(REPORT_GROUPS) as [keyof typeof REPORT_GROUPS, string][];

export default async function ReportIndexPage() {
  const { permissions } = await requireUser();
  const slugs = allowedReports(permissions);
  if (slugs.length === 0) forbidden();

  return (
    <>
      <PageHeader
        title="帳票"
        description="期間を選んで数字を確認し、表ごとのCSVか、1つにまとめたExcelとPDFで出力します。"
        trail={[{ label: "経営分析" }]}
      />
      <div className="gap-5 lg:columns-2 2xl:columns-3">
        {groups.map(([key, label]) => {
          const reports = slugs.filter((slug) => REPORTS[slug].group === key);
          if (reports.length === 0) return null;
          return (
            <Card key={key} className="mb-5 break-inside-avoid gap-0 pb-0">
              <CardHeader className="pb-3">
                <CardTitle>{label}</CardTitle>
              </CardHeader>
              <CardContent className="px-0">
                <ul className="divide-y border-t">
                  {reports.map((slug) => (
                    <li key={slug} className="relative flex gap-3 px-6 py-3 transition-colors hover:bg-accent/40">
                      <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <div className="min-w-0">
                        <Link href={`/reports/${slug}`} className="text-sm font-medium text-primary after:absolute after:inset-0">
                          {REPORTS[slug].title}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted-foreground">{REPORTS[slug].description}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
