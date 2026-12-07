import { SectionCard } from "@/components/common/section-card";
import { ActivityList } from "@/features/audit-logs/activity-list";
import { listDocumentHistory } from "@/features/audit-logs/queries";

/** 伝票の詳細画面に置く履歴。だれが、いつ、何をしたかを新しい順に並べる */
export async function DocumentHistory({ targets }: { targets: Parameters<typeof listDocumentHistory>[0] }) {
  return (
    <div className="mt-5">
      <SectionCard title="履歴">
        <ActivityList activities={await listDocumentHistory(targets)} />
      </SectionCard>
    </div>
  );
}
