import { resetDatabase } from "./reset-database";

export default async function setup() {
  await resetDatabase("erp_demo_test", { withHistory: true });
}
