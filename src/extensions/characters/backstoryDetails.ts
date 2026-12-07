import type { TFunction } from "i18next";
import type { CharacterBackstory, CharacterTaste } from "./characterTypes";
import { titleEndReasonKeyOf } from "./titleEndReasons";

/**
 * Why a title or office ended, for the details screen and CSV. Uses the saved key, else the saved
 * English when it is one the simulation writes; a reason written any other way is shown as written.
 */
export function formatTitleEndReason(reason: string | undefined, t: TFunction, reasonKey?: string): string {
  const key = reasonKey ?? titleEndReasonKeyOf(reason);
  if (key?.startsWith("resigned."))
    return t("characters.resignedFor", { reason: t(`characters.officeExitReasonNames.${key.slice(9)}`) });
  if (key) {
    const translated = t(`characters.titleEndReasons.${key}`, { defaultValue: "" });
    if (translated) return translated;
  }
  return reason ?? "";
}

export function formatCharacterTaste(taste: CharacterTaste, t: TFunction): string {
  const label = t(`characters.tasteNames.${taste.id}`, { defaultValue: taste.id });
  const aspect =
    taste.aspect && taste.aspect !== "preference" ? ` · ${t(`characters.tasteAspectNames.${taste.aspect}`)}` : "";
  return `${label} (${taste.intensity})${aspect}`;
}

/** One formatter for Details and CSV, including optional old-save-safe profile extensions. */
export function backstoryDetailRows(
  backstory: CharacterBackstory,
  t: TFunction,
  targetName: (type: "character" | "state" | "burg", id: number) => string
): Array<{ key: string; label: string; value: string }> {
  const rows: Array<{ key: string; label: string; value: string }> = [];
  const add = (key: string, value: string) => rows.push({ key, label: t(`characters.${key}`), value });
  if (backstory.origin.migration) add("migration", t(`characters.migrationNames.${backstory.origin.migration}`));
  if (backstory.origin.familyOccupation)
    add("familyOccupation", t(`characters.familyOccupationNames.${backstory.origin.familyOccupation}`));
  if (backstory.goals?.length)
    add(
      "goals",
      backstory.goals
        .map(
          g =>
            `${t(`characters.goalNames.${g.kind}`)}${g.target ? ` — ${targetName(g.target.type, g.target.id)}` : ""} (${g.intensity}, ${t(`characters.goalStatusNames.${g.status}`)})`
        )
        .join("; ")
    );
  if (backstory.principles?.length)
    add("principles", backstory.principles.map(p => t(`characters.principleNames.${p}`)).join(", "));
  if (backstory.compassionScope)
    add("compassionScope", t(`characters.compassionScopeNames.${backstory.compassionScope}`));
  if (backstory.religiousWar) add("religiousWar", t(`characters.religiousWarNames.${backstory.religiousWar}`));
  if (backstory.lifeEvents?.length)
    add(
      "lifeEvents",
      backstory.lifeEvents
        .map(e => `${e.year}: ${e.title} — ${formatTitleEndReason(e.reason, t, e.reasonKey)}`)
        .join("; ")
    );
  return rows;
}
