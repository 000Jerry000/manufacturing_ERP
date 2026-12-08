import { forbidden, redirect } from "next/navigation";
import { ANALYSES } from "@/features/reports/definition";
import { requireUser } from "@/server/auth/session";

/** メニューの「分析」から、使える分析の先頭を開く。全体の指標は、経営ダッシュボードで別に開く */
export default async function AnalysisIndexPage() {
  const { permissions } = await requireUser();
  const first = Object.values(ANALYSES).find(
    (analysis) => analysis !== ANALYSES.management && analysis.allowed(permissions),
  );
  if (!first) forbidden();
  redirect(first.href);
}
