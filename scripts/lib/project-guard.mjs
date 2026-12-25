import assert from "node:assert/strict";
import { protectedProject } from "../../lib/supabase/project-target.mjs";
export { protectedProject, exampleProjectRef, placeholderProjectRef } from "../../lib/supabase/project-target.mjs";

// Shared by deployment checks and operator-only file timing diagnostics.
// Never include user-supplied URLs or credentials in assertion messages.
export function validateTarget(url, expectedProject) {
  assert.ok(typeof expectedProject === "string" && /^[a-z0-9]{20}$/u.test(expectedProject),
    "Invalid expected project reference");
  assert.ok(!protectedProject(expectedProject), "Replace the example project reference");
  assert.ok(url === `https://${expectedProject}.supabase.co`, "Supabase target does not match the expected project");
}

// Pin the new project independently of the connection URL and credentials in
// the protected deployment environment. Neither worker has a default target.
export function approvedWorkerProject(env, ref) {
  return typeof ref === "string" && /^[a-z0-9]{20}$/u.test(ref)
    && !protectedProject(ref) && env.CHOIRSPACE_WORKER_PROJECT_REF === ref;
}
