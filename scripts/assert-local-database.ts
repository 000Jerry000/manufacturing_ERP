/**
 * 開発用のコマンド(db:migrate、db:reset)の前に実行し、接続先が手元の PC のデータベースであることを確かめる。
 * これらは、データベースを作り直すことがあるため、本番では使わない(本番は npm run db:deploy)。
 */
import "dotenv/config";
import { describeDatabase, directDatabaseUrl, isLocalDatabase } from "./database-url";

const targets = [...new Set([directDatabaseUrl(), process.env.DATABASE_URL ?? ""])];
const remote = targets.filter((url) => !isLocalDatabase(url));
if (remote.length > 0) {
  console.error(
    `このコマンドは、手元の PC のデータベースにだけ使えます(接続先: ${remote.map(describeDatabase).join(", ")})。\n` +
      "本番のマイグレーションは npm run db:deploy で行います。",
  );
  process.exit(1);
}
