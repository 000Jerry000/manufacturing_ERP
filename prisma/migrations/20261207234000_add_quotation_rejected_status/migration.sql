-- 追加した値は、同じトランザクションの中では使えないため、データの移行とは分ける
ALTER TYPE "QuotationStatus" ADD VALUE 'REJECTED' BEFORE 'APPROVED';
