import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx --conditions=react-server prisma/seed.ts",
  },
  datasource: {
    // prisma generate は接続不要なため、未設定でも失敗させない
    url: process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || "",
  },
});
