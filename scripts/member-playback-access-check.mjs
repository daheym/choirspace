import { readFileSync } from "node:fs";
import { assertLocalMigrationHistory, localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";

const container = localDatabaseContainer();
assertLocalMigrationHistory(container);
console.log(runLocalPsql(readFileSync("supabase/tests/member_playback_access.sql", "utf8"), container).trim());
