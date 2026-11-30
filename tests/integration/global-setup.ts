import { databaseUrlFor, loadTestEnv, prepareDatabase } from "../helpers/test-db";

/** Creates/migrates the dedicated integration-test database once per run. */
export default async function setup() {
  loadTestEnv();
  await prepareDatabase(databaseUrlFor("test"));
}
