import { defineConfig, devices } from "@playwright/test";
import { testEnvironment } from "./tests/support/test-env";

const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`;

/** 本番ビルドを専用データベースで起動し、インストール済みの Google Chrome で操作する */
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/support/e2e-setup.ts",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `${BASE_URL}/login`,
    env: testEnvironment("erp_e2e", BASE_URL),
    timeout: 240_000,
    reuseExistingServer: false,
  },
});
