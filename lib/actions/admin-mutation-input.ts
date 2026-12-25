import "server-only";

export type AdminMutationFieldPolicy = Readonly<{
  names: ReadonlySet<string>;
  patterns?: readonly RegExp[];
}>;

export function mutationFields(...names: string[]): AdminMutationFieldPolicy {
  return Object.freeze({ names: new Set(names) });
}

export function mutationFieldsWithPatterns(
  names: readonly string[],
  ...patterns: RegExp[]
): AdminMutationFieldPolicy {
  return Object.freeze({ names: new Set(names), patterns: Object.freeze(patterns) });
}

export function assertApprovedMutationFields(
  formData: FormData,
  policy: AdminMutationFieldPolicy,
) {
  for (const name of formData.keys()) {
    if (name.startsWith("$ACTION_")) continue;
    if (policy.names.has(name)) continue;
    if (policy.patterns?.some((pattern) => pattern.test(name))) continue;
    throw new Error("The submitted mutation contains an unsupported field.");
  }
}
