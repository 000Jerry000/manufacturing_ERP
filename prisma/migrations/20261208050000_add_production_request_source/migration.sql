-- 追加した値は、同じトランザクションの中では使えないため、制約の追加とは分ける
ALTER TYPE "PurchaseRequestSource" ADD VALUE 'PRODUCTION';
