"use server";

import { assertWritesEnabled } from "@/lib/write-freeze";

export async function assertClientMutationAllowedAction() {
  assertWritesEnabled();
}
