/** Creates and migrates the e2e database (invoked by the Playwright webServer command). */
import { databaseUrlFor, loadTestEnv, prepareDatabase } from "./test-db";

async function main() {
  loadTestEnv();
  const url = process.env.DATABASE_URL?.includes("_e2e") ? process.env.DATABASE_URL : databaseUrlFor("e2e");
  await prepareDatabase(url);
  console.log("[e2e] database ready");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
