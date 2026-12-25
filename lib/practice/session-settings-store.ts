import "server-only";
import type { PracticeReadContext } from "./read-model";
import { parseGuidedPracticeSettings } from "./session-settings";
import { editablePracticeCards } from "./session-card-settings";

export async function loadGuidedPracticeSettings(context: PracticeReadContext) {
  const { data, error } = await context.supabase.from("guided_practice_settings").select("settings").eq("ensemble_id", context.ensembleId).maybeSingle();
  if (error) throw error;
  if (!data) return editablePracticeCards();
  const settings = parseGuidedPracticeSettings(data.settings);
  if (!settings) throw new Error("Invalid Guided Practice settings");
  return settings;
}
