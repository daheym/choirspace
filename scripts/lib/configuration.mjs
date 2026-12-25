import nextEnv from "@next/env";
import { validateInstallation } from "../../lib/installation-config.mjs";

export function installation() {
  nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error() {
    throw new Error("Unable to load environment files. Check their encoding and permissions.");
  } });
  return validateInstallation(process.env);
}
