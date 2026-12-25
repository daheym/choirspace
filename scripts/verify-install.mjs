import { installation } from "./lib/configuration.mjs";
import { explainFailure, operatorDatabase, SetupError, verifyInstall } from "./lib/operator-database.mjs";

let sql;
try {
  const args = process.argv.slice(2);
  if (args[0] === "--") args.shift();
  if (args.length > 1 || (args.length && args[0] !== "--empty")) {
    throw new SetupError("Use pnpm db:verify or pnpm db:verify -- --empty for a new installation.");
  }
  sql = operatorDatabase(installation());
  const empty = args[0] === "--empty";
  const report = await sql.begin("read only", (tx) => verifyInstall(tx, { empty }));
  console.log("Verified migrations, singleton choir, RLS, grants, Auth triggers, Storage and scheduled jobs.", report);
  if (empty) console.log("The application has no accounts, choir content or uploads.");
} catch (error) {
  console.error(error?.message?.startsWith("Choirspace configuration") ? error.message : explainFailure(error));
  process.exitCode = 1;
} finally {
  await sql?.end({ timeout: 2 });
}
