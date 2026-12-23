import { evaluateHabitat } from "@/dungeon-editor/core/habitat/evaluate";
import type { HabitatPlan } from "@/dungeon-editor/core/habitat/types";
import { download } from "./dungeonEditorFile";

export function serializeHabitat(plan: HabitatPlan): string {
  const evaluation = { sealed: evaluateHabitat(plan, "sealed"), supported: evaluateHabitat(plan, "supported") };
  return JSON.stringify({ format: "fmg-closed-habitat", ...plan, evaluation }, null, 2);
}
export function exportHabitatJson(plan: HabitatPlan): void {
  download(serializeHabitat(plan), "application/json", "habitat.fmg-closed-habitat.json");
}
