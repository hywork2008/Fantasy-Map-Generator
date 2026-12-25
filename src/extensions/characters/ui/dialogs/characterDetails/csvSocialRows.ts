import type { TFunction } from "i18next";
import { formatCharacterTaste } from "@/extensions/characters/backstoryDetails";
import { getFavorBand, getSolidarityBand } from "@/extensions/characters/backstoryProfile";
import { formatCharacterAge } from "@/extensions/characters/characterAge";
import type { Character } from "@/extensions/characters/characterTypes";
import { formatFlavorHook } from "@/extensions/characters/utils/flavorHookLabels";
import type { CharacterSheet } from "./characterSheet";
import { getCountryStateId, getOfficeLabel } from "./characterStanding";
import { getAffinityText, type RelationEntry } from "./socialTies";

/** Dynastic ties and what States think of the character. */
export function stateTieRows(sheet: CharacterSheet, t: TFunction): string[] {
  const { character, states } = sheet;
  const rows: string[] = [];
  // Dynastic Ties
  if (character.marriages && character.marriages.length > 0) {
    rows.push(t("characters.dynasticTies"));
    character.marriages.forEach(stateId => {
      const stateName = states[stateId]?.name ?? t("characters.unknown");
      rows.push(t("characters.marriedInto", { state: stateName }));
    });
  }

  // Affinities
  if (character.affinities && Object.keys(character.affinities).length > 0) {
    rows.push(t("characters.stateAffinities"));
    Object.entries(character.affinities).forEach(([stateIdStr, score]) => {
      const stateId = Number(stateIdStr);
      const state = states[stateId];
      if (state && !state.removed) {
        const text = getAffinityText(score, t);
        rows.push(`${state.name}, ${t("characters.affinity", { score, affinity: text })}`);
      }
    });
  }
  return rows;
}

/** Origin, commitment, tastes, hooks and bonds. */
export function backstoryRows(sheet: CharacterSheet, t: TFunction): string[] {
  const { character, characters, formatBurgPlace, backstory, profileRows, dynasty } = sheet;
  if (!backstory) return [];
  const rows: string[] = [];
  rows.push(t("characters.origin"));
  rows.push(
    `${t("characters.socialStratum")}, ${t(`characters.socialStratumNames.${backstory.origin.socialStratum}`)}`
  );
  rows.push(`${t("characters.estateStatus")}, ${t(`characters.estateStatusNames.${backstory.origin.estateStatus}`)}`);
  rows.push(`${t("characters.birthPlace")}, ${formatBurgPlace(backstory.origin.birthBurgId)}`);
  rows.push(`${t("characters.homePlace")}, ${formatBurgPlace(backstory.origin.homeBurgId)}`);
  rows.push(`${t("characters.raisedIn")}, ${t(`characters.raisedInNames.${backstory.origin.raisedIn}`)}`);
  if (backstory.origin.lineageName) {
    rows.push(`${t("characters.lineage")}, ${backstory.origin.lineageName}`);
  }
  if (dynasty?.motto) {
    rows.push(`${t("characters.houseMotto")}, ${dynasty.motto}`);
  }

  rows.push(t("characters.commitment"));
  rows.push(
    `${t("characters.commitmentPrimary")}, ${t(`characters.commitmentKindNames.${backstory.commitment.primary.kind}`)}`
  );
  if (backstory.commitment.secondary) {
    rows.push(
      `${t("characters.commitmentSecondary")}, ${t(`characters.commitmentKindNames.${backstory.commitment.secondary.kind}`)}`
    );
  }
  rows.push(`${t("characters.commitmentIntensity")}, ${backstory.commitment.intensity}`);
  rows.push(
    `${t("characters.conflictPolicy")}, ${t(`characters.conflictPolicyNames.${backstory.commitment.conflictPolicy}`)}`
  );

  rows.push(t("characters.tastes"));
  const likes = backstory.tastes
    .filter(taste => taste.polarity === "like")
    .slice()
    .sort((a, b) => b.intensity - a.intensity);
  const dislikes = backstory.tastes
    .filter(taste => taste.polarity === "dislike")
    .slice()
    .sort((a, b) => b.intensity - a.intensity);
  const formatTaste = (taste: (typeof backstory.tastes)[number]) => formatCharacterTaste(taste, t);
  for (const row of profileRows) rows.push(`${row.label}, ${row.value}`);
  if (likes.length) {
    rows.push(`${t("characters.likes")}, ${likes.map(formatTaste).join("; ")}`);
  }
  if (dislikes.length) {
    rows.push(`${t("characters.dislikes")}, ${dislikes.map(formatTaste).join("; ")}`);
  }

  if (backstory.hooks?.length) {
    rows.push(t("characters.flavorHooks"));
    for (const hook of backstory.hooks) rows.push(formatFlavorHook(hook, t, character));
  }

  if (backstory.bonds?.length) {
    rows.push(t("characters.bonds"));
    for (const bond of backstory.bonds) {
      const target =
        bond.targetType === "character"
          ? (characters.find(c => c.i === bond.targetId)?.name ?? String(bond.targetId))
          : `${bond.targetType}:${String(bond.targetId)}`;
      const kindLabel = t(`characters.bondKindNames.${bond.kind}`, { defaultValue: bond.kind });
      rows.push(`${kindLabel} -> ${target} (${String(bond.strength)})`);
    }
  }
  return rows;
}

/** People the character feels close to (`solidarity`) or drawn to (`favor`). */
export function relationRows(
  character: Character,
  entries: readonly RelationEntry[],
  kind: "solidarity" | "favor",
  t: TFunction
): string[] {
  if (!entries.length) return [];
  const rows: string[] = [];
  rows.push(t(kind === "solidarity" ? "characters.characterSolidarity" : "characters.characterFavor"));
  rows.push(
    [
      t("characters.name"),
      t("characters.score"),
      t("characters.relation"),
      t("characters.titleOrRole"),
      t("characters.age"),
      t("characters.gender"),
      t("characters.socialStratum"),
      t("characters.sameCountry")
    ].join(", ")
  );
  for (const { other, score } of entries) {
    const band = kind === "solidarity" ? getSolidarityBand(score) : getFavorBand(score);
    const sameCountry = getCountryStateId(character) === getCountryStateId(other);
    const stratum = other.backstory?.origin.socialStratum;
    rows.push(
      [
        other.name,
        String(score),
        t(`characters.${kind}Band.${band}`),
        getOfficeLabel(other) || t("characters.notAvailable"),
        formatCharacterAge(other),
        t(`characters.${other.gender}`),
        stratum ? t(`characters.socialStratumNames.${stratum}`) : t("characters.notAvailable"),
        sameCountry ? t("characters.yes") : t("characters.no")
      ].join(", ")
    );
  }
  return rows;
}
