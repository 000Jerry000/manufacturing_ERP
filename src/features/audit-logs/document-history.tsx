import { SectionCard } from "@/components/common/section-card";
import { ActivityList } from "@/features/audit-logs/activity-list";
import { listDocumentHistory } from "@/features/audit-logs/queries";
import type { AuditChanges } from "@/lib/audit";

type DocumentHistoryProps = {
  targets: Parameters<typeof listDocumentHistory>[0];
  /** 変更の前後も見られるようにする。伝票を見られる人に、すべての項目を見せてよい場合だけ指定する */
  showChanges?: boolean;
};

/** 伝票の詳細画面に置く履歴。だれが、いつ、何をしたかを新しい順に並べる */
export async function DocumentHistory({ targets, showChanges = false }: DocumentHistoryProps) {
  const rows = await listDocumentHistory(targets);
  return (
    <div className="mt-4">
      <SectionCard title="履歴">
        <ActivityList
          activities={rows.map(({ changes, ...row }) => ({
            ...row,
            changes: showChanges ? (changes as AuditChanges | null) : null,
          }))}
        />
      </SectionCard>
    </div>
  );
}
