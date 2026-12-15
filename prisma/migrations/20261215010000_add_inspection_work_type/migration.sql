-- 作業実績の種類に「検査」を加え、段取り・加工・検査の時間を分けて集計できるようにする。
-- 追加した値は同じトランザクションでは使えないため、ほかの変更とは分ける
ALTER TYPE "WorkType" ADD VALUE 'INSPECTION' BEFORE 'REWORK';
