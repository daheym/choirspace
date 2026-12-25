/** Passwords exist only for the lifetime of the disposable test runner. */
export function testLogin(role: "owner" | "member" | "privacy") {
  const value = process.env["CHOIRSPACE_E2E_" + role.toUpperCase()];
  if (!value) throw new Error("Use the disposable database replay runner to create local test users.");
  return value;
}
