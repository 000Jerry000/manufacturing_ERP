import { REPORT_PERMISSIONS } from "@/features/reports/access";
import { reportDocument } from "@/features/reports/export";
import { periodParams, rangeOf } from "@/features/reports/period";
import { REPORTS, isReportSlug } from "@/features/reports/reports";
import { getCompanySetting } from "@/features/settings/service";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportDocument, exportFormatOf } from "@/server/table-export";

/** 帳票の数字と表を、1 つの Excel(表ごとのシート)か PDF にまとめて出力する */
export const GET = authorizedRoute(REPORT_PERMISSIONS, async (context, request, { slug = "" }) => {
  if (!isReportSlug(slug)) return new Response("対象の帳票が見つかりません", { status: 404 });
  const { permissions } = context.actor;
  if (!REPORTS[slug].allowed(permissions)) return new Response("この操作を行う権限がありません", { status: 403 });

  const { fiscalYearStartMonth } = await getCompanySetting();
  const range = rangeOf(periodParams.parse(searchParamsOf(request)), fiscalYearStartMonth);
  const format = exportFormatOf(request) === "pdf" ? "pdf" : "xlsx";
  return exportDocument(context, format, "report", await reportDocument(slug, range, permissions));
});
