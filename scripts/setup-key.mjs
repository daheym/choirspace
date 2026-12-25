import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const file = ".env.local";
const name = "CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY";
if (process.env[name] || [file, ".env", ".env.production", ".env.production.local"].some((path) =>
  existsSync(path) && /^\s*(?:export\s+)?CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY\s*=/mu.test(readFileSync(path, "utf8"))
)) {
  console.error("A calendar key or assignment already exists. Keep the existing key. Remove an empty assignment before retrying.");
  process.exitCode = 1;
} else {
  appendFileSync(file, "\n" + name + "=" + randomBytes(32).toString("base64") + "\n", { mode: 0o600 });
  console.log("Created a calendar encryption key in .env.local. Keep it private and back it up securely.");
}
