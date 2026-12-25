import { installation } from "./lib/configuration.mjs";
import { operatorDatabase, explainFailure } from "./lib/operator-database.mjs";
import { ownerInput, provisionFirstOwner } from "./lib/first-owner.mjs";

let sql;
try {
  const config = installation();
  const input = ownerInput(process.argv.slice(2), config);
  sql = operatorDatabase(config);
  const result = await provisionFirstOwner(sql, config, input);
  console.log(result === "pending"
    ? "First owner already pending. Use the existing email or add --resend after the cooldown."
    : "Password setup email requested. Open it, confirm, choose a password and sign in. Check local mail capture for local installs.");
} catch (error) {
  console.error(error?.message?.startsWith("Choirspace configuration") ? error.message : explainFailure(error));
  process.exitCode = 1;
} finally {
  await sql?.end({ timeout: 2 });
}
