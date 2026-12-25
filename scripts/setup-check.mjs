import { installation } from "./lib/configuration.mjs";

try {
  const { warnings } = installation();
  for (const message of warnings) console.warn(message);
  console.log("Configuration format and target checks passed. Run pnpm db:verify to check the database.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
