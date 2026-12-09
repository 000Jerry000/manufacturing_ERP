-- Prisma の PostgreSQL アダプターは、日時を時差なしの UTC として送り、受け取った時差も読み捨てる。
-- セッションのタイムゾーンが UTC でないと、アプリでは正しく見えても、実際の時刻とずれて保存される。
-- 接続プールを通しても効くように、接続文字列ではなくデータベースに設定する。
DO $$
DECLARE
  target record;
BEGIN
  -- すでにずれて保存された日時を、アプリが書き込んだ時刻に直す。UTC で動いていた場合は何もしない。
  -- 追記専用の表のトリガーを止めずに済むよう、UPDATE ではなく列の変換を使う。
  -- number_sequences の日時はデータベースの now() で記録しているため、ずれていない。
  IF current_setting('TimeZone') NOT IN ('UTC', 'Etc/UTC', 'GMT') THEN
    FOR target IN
      SELECT c.oid::regclass AS table_name,
        string_agg(
          format(
            'ALTER COLUMN %1$I TYPE %2$s USING (%1$I AT TIME ZONE current_setting(''TimeZone'')) AT TIME ZONE ''UTC''',
            a.attname, format_type(a.atttypid, a.atttypmod)
          ),
          ', '
        ) AS changes
      FROM pg_class c
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND a.atttypid = 'timestamptz'::regtype
        AND c.relname NOT IN ('_prisma_migrations', 'number_sequences')
      GROUP BY c.oid
    LOOP
      EXECUTE format('ALTER TABLE %s %s', target.table_name, target.changes);
    END LOOP;
  END IF;

  EXECUTE format('ALTER DATABASE %I SET timezone TO ''UTC''', current_database());
END $$;
