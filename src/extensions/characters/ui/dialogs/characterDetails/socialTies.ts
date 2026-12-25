import type { TFunction } from "i18next";
import { backstoryDetailRows } from "@/extensions/characters/backstoryDetails";
import type { Character } from "@/extensions/characters/characterTypes";
import type { CharacterWorld } from "./characterWorld";

/** A State's opinion of a character in one word. */
export function getAffinityText(score: number, t: TFunction): string {
  if (score >= 50) return t("characters.friendly");
  if (score >= 20) return t("characters.positive");
  if (score <= -50) return t("characters.hostile");
  if (score <= -20) return t("characters.negative");
  return t("characters.neutral");
}

/** Background and the people a character feels close to or drawn to. */
export function readSocialTies(
  character: Character,
  world: CharacterWorld,
  formatBurgPlace: (burgId: number | undefined) => string,
  t: TFunction
) {
  const { characters, states, dynasties } = world;
  const backstory = character.backstory;
  const profileRows = backstory
    ? backstoryDetailRows(backstory, t, (type, id) => {
        if (type === "character") return characters.find(c => c.i === id)?.name ?? t("characters.unknown");
        if (type === "state") return states[id]?.name ?? t("characters.unknown");
        return formatBurgPlace(id);
      })
    : [];
  const dynasty =
    backstory?.origin.lineageId !== undefined ? dynasties.find(d => d.i === backstory.origin.lineageId) : undefined;
  const mapRelationEntries = (map: Record<number, number> | undefined) =>
    Object.entries(map ?? {})
      .map(([idStr, score]) => {
        const other = characters.find(c => c.i === Number(idStr));
        return other ? { other, score } : null;
      })
      .filter((entry): entry is { other: (typeof characters)[number]; score: number } => entry !== null)
      .sort((a, b) => b.score - a.score);
  const solidarityEntries = mapRelationEntries(character.solidarity);
  const favorEntries = mapRelationEntries(character.favor);

  return { backstory, profileRows, dynasty, solidarityEntries, favorEntries };
}

export type RelationEntry = ReturnType<typeof readSocialTies>["solidarityEntries"][number];
