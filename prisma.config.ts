import "dotenv/config";
import { defineConfig } from "prisma/config";
import { directDatabaseUrl } from "./scripts/database-url";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx --conditions=react-server prisma/seed.ts",
  },
  datasource: {
    // マイグレーションは接続プールを通さずに行う(scripts/database-url.ts を参照)。
    // prisma generate は接続不要なため、未設定でも失敗させない
    url: directDatabaseUrl(),
  },
});
