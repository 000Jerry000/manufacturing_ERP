-- 画面の言葉を「製造指示」から「指示書」に変えたことに合わせて、権限の名前を直す。コードと割り当ては変わらない
UPDATE "permissions" SET "name" = replace("name", '製造指示', '指示書'), "updated_at" = CURRENT_TIMESTAMP
WHERE "name" LIKE '%製造指示%';
