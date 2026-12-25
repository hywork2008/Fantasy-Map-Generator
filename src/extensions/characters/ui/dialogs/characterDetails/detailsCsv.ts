import type { TFunction } from "i18next";
import { dnd5ePreset, getDnd5eAbilityModifier } from "@/extensions/characters/abilityPresets";
import { ARCANE_CALAMITY_MIN, arcaneRangeMeters, lifetimeCalamityBudget } from "@/extensions/characters/arcane";
import { formatTitleEndReason } from "@/extensions/characters/backstoryDetails";
import { formatCharacterAge } from "@/extensions/characters/characterAge";
import { HEALTH_FULL } from "@/extensions/characters/characterHealth";
import { getWorldContext } from "@/extensions/characters/charactersContext";
import { getAbilityValue } from "@/extensions/characters/personFactory";
import { specializationCsvRows } from "@/extensions/characters/specializationExport";
import { readEconomyPractice } from "@/extensions/characters/specializationRuntime";
import {
  getCharacterEpithetSuffix,
  getCharacterRoleLabel,
  getCharacterTitleLabel
} from "@/extensions/characters/utils/characterLabels";
import type { CharacterSheet } from "./characterSheet";
import { reputationLabelI18nKey } from "./characterStanding";
import { backstoryRows, relationRows, stateTieRows } from "./csvSocialRows";
import { formatWarService } from "./warService";

/** Saves the character sheet as a CSV file. */
export function downloadCharacterCsv(sheet: CharacterSheet, hasDnd5e: boolean, t: TFunction): void {
  const { character } = sheet;
  const csvContent = characterCsvRows(sheet, hasDnd5e, t).join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${character.name.replace(/\s+/g, "_")}_details.csv`;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function characterCsvRows(sheet: CharacterSheet, hasDnd5e: boolean, t: TFunction): string[] {
  const { character, solidarityEntries, favorEntries } = sheet;
  return [
    ...identityRows(sheet, t),
    ...lifeRows(sheet, t),
    ...(hasDnd5e ? [] : familyRows(sheet, t)),
    ...(hasDnd5e ? dnd5eRows(sheet, t) : skillAndPersonalityRows(sheet, t)),
    ...officeRows(sheet, t),
    ...stateTieRows(sheet, t),
    ...backstoryRows(sheet, t),
    ...relationRows(character, solidarityEntries, "solidarity", t),
    ...relationRows(character, favorEntries, "favor", t),
    ...(hasDnd5e ? [] : specializationCsvRows(character, getWorldContext().pack.languageWorld, readEconomyPractice))
  ];
}

/** Who the character is. */
function identityRows(sheet: CharacterSheet, t: TFunction): string[] {
  const {
    character,
    cultureName,
    raceName,
    showSupernatural,
    supernaturalRace,
    supernatural,
    arcaneScore,
    bandId,
    raceAppearanceText,
    statusText,
    healthValue,
    sickStatusText
  } = sheet;
  const rows: string[] = [];
  // Basic Info
  rows.push(t("characters.personalInformation"));
  rows.push(`${t("characters.name")}, ${character.name}${getCharacterEpithetSuffix(character)}`);
  rows.push(`${t("characters.age")}, ${formatCharacterAge(character)}`);
  rows.push(`${t("characters.gender")}, ${t(`characters.${character.gender}`)}`);
  rows.push(`${t("characters.status")}, ${statusText}`);
  if (!character.dead) {
    rows.push(
      `${t("characters.health")}, ${healthValue}/${HEALTH_FULL}${sickStatusText ? ` (${sickStatusText})` : ""}`
    );
  }
  rows.push(`${t("characters.culture")}, ${cultureName}`);
  rows.push(`${t("characters.race")}, ${raceName}`);
  if (raceAppearanceText) rows.push(`${t("characters.raceAppearance")}, ${raceAppearanceText}`);
  if (showSupernatural) {
    rows.push(
      `${t("characters.arcane")}, ${arcaneScore} (${t(`characters.arcaneBand.${bandId}`)}; ${t("characters.arcaneRange", { meters: arcaneRangeMeters(arcaneScore) })})`
    );
    if (arcaneScore >= ARCANE_CALAMITY_MIN) {
      rows.push(
        `${t("characters.arcaneWorkings", {
          spent: character.arcaneWorkingsSpent ?? 0,
          budget: lifetimeCalamityBudget(supernaturalRace?.lifespan)
        })}`
      );
    }
    rows.push(`${t("characters.durability")}, ${supernatural.durability.toFixed(2)}`);
  }
  return rows;
}

/** Place, appearance, renown and wealth. */
function lifeRows(sheet: CharacterSheet, t: TFunction): string[] {
  const {
    character,
    viewFromPlayer,
    appearanceToYouKindKey,
    militaryVis,
    armyStanding,
    foreignReputation,
    looks,
    demonTrueForm,
    demonTrueLooks,
    demonTrueHorns,
    demonViewFromPlayer,
    demonAppearanceToYouKindKey,
    demonIdentityReplacements,
    formatDemonIdentityReplacement,
    locationStr
  } = sheet;
  const rows: string[] = [];
  rows.push(`${t("characters.location")}, ${locationStr}`);
  rows.push(
    `${t("characters.appearance")}, ${character.appearance ?? t("characters.notAvailable")} (${t("characters.appearanceSameRaceHint")})`
  );
  if (viewFromPlayer && appearanceToYouKindKey) {
    rows.push(
      `${t("characters.appearanceToYou")}, ${viewFromPlayer.score} (${t(`characters.${appearanceToYouKindKey}`)}); ${viewFromPlayer.reaction}`
    );
  }
  if (looks) {
    rows.push(
      `${t("characters.looks")}, stature ${looks.stature}, build ${looks.build}, symmetry ${looks.symmetry}, refinement ${looks.refinement}, vitality ${looks.vitality}, ornament ${looks.ornament}`
    );
  }
  if (demonTrueForm) {
    rows.push(`${t("characters.demonTrueAppearance")}, ${demonTrueForm.appearance}`);
    if (demonViewFromPlayer && demonAppearanceToYouKindKey) {
      rows.push(
        `${t("characters.appearanceToYou")}, ${demonViewFromPlayer.score} (${t(`characters.${demonAppearanceToYouKindKey}`)}); ${demonViewFromPlayer.reaction}`
      );
    }
    rows.push(`${t("characters.demonTrueHorns")}, ${demonTrueHorns}`);
    if (demonTrueLooks) {
      rows.push(
        `${t("characters.demonTrueLooks")}, stature ${demonTrueLooks.stature}, build ${demonTrueLooks.build}, symmetry ${demonTrueLooks.symmetry}, refinement ${demonTrueLooks.refinement}, vitality ${demonTrueLooks.vitality}, ornament ${demonTrueLooks.ornament}`
      );
    }
  }
  if (demonIdentityReplacements.length) {
    rows.push(t("characters.demonIdentityHistory"));
    for (const replacement of demonIdentityReplacements) rows.push(formatDemonIdentityReplacement(replacement));
  }
  rows.push(`${t("characters.prestige")}, ${character.prestige ?? t("characters.notAvailable")}`);
  if (militaryVis >= 0.4) {
    rows.push(`${t("characters.militaryStanding")}, ${armyStanding}`);
  }
  if (foreignReputation && foreignReputation.label !== "home") {
    rows.push(
      `${t("characters.reputationAmongYou")}, ${t(reputationLabelI18nKey(foreignReputation.label))} (${t("characters.reputationHonor", { honor: foreignReputation.honor })}${foreignReputation.dread > 0 ? `; ${t("characters.reputationDread", { dread: foreignReputation.dread })}` : ""})`
    );
  }
  if (character.militaryRecord?.services.length) {
    rows.push(
      `${t("characters.warRecord")}, ${t("characters.warRecordWars", { count: character.militaryRecord.wars })}`
    );
    for (const service of character.militaryRecord.services) {
      rows.push(formatWarService(character, service, t));
    }
  }
  rows.push(`${t("characters.wealth")}, ${character.wealth ?? 0}`);
  return rows;
}

/** Spouses and descendants. */
function familyRows(sheet: CharacterSheet, t: TFunction): string[] {
  const { character } = sheet;
  const rows: string[] = [];
  // Family
  if (character.family) {
    rows.push(t("characters.family"));
    rows.push(`${t("characters.spouses")}, ${character.family.spouses}`);
    rows.push(`${t("characters.children")}, ${character.family.children}`);
    rows.push(`${t("characters.grandchildren")}, ${character.family.grandchildren}`);
    if (character.family.greatGrandchildren > 0) {
      rows.push(`${t("characters.greatGrandchildrenLabel")}, ${character.family.greatGrandchildren}`);
    }
  }
  return rows;
}

/** Ability scores and modifiers. */
function dnd5eRows(sheet: CharacterSheet, t: TFunction): string[] {
  const { character } = sheet;
  const rows: string[] = [];
  rows.push(t("characters.dnd5e"));
  for (const stat of dnd5ePreset.stats) {
    const score = getAbilityValue(character, stat.key) ?? stat.default;
    const modifier = getDnd5eAbilityModifier(score);
    rows.push(`${stat.label} (${stat.key}), ${score}, ${modifier >= 0 ? `+${modifier}` : modifier}`);
  }
  return rows;
}

/** Skills and personality. */
function skillAndPersonalityRows(sheet: CharacterSheet, t: TFunction): string[] {
  const { character } = sheet;
  const rows: string[] = [];
  rows.push(t("characters.skills"));
  rows.push(`${t("characters.artistry")}, ${character.skills.artistry}`);
  rows.push(`${t("characters.diplomacy")}, ${character.skills.diplomacy}`);
  rows.push(`${t("characters.engineering")}, ${character.skills.engineering}`);
  rows.push(`${t("characters.geography")}, ${character.skills.geography}`);
  rows.push(`${t("characters.intrigue")}, ${character.skills.intrigue}`);
  rows.push(`${t("characters.learning")}, ${character.skills.learning}`);
  rows.push(`${t("characters.martial")}, ${character.skills.martial}`);
  rows.push(`${t("characters.prowess")}, ${character.skills.prowess}`);
  rows.push(`${t("characters.stewardship")}, ${character.skills.stewardship}`);
  rows.push(t("characters.personality"));
  rows.push(`${t("characters.boldness")}, ${character.personality.boldness}`);
  rows.push(`${t("characters.compassion")}, ${character.personality.compassion}`);
  rows.push(`${t("characters.confidence")}, ${character.personality.confidence ?? t("characters.notAvailable")}`);
  rows.push(`${t("characters.energy")}, ${character.personality.energy}`);
  rows.push(`${t("characters.greed")}, ${character.personality.greed}`);
  rows.push(`${t("characters.guile")}, ${character.personality.guile}`);
  rows.push(`${t("characters.honor")}, ${character.personality.honor}`);
  rows.push(`${t("characters.piety")}, ${character.personality.piety}`);
  rows.push(`${t("characters.rationality")}, ${character.personality.rationality}`);
  rows.push(`${t("characters.sociability")}, ${character.personality.sociability}`);
  rows.push(`${t("characters.vengefulness")}, ${character.personality.vengefulness}`);
  rows.push(`${t("characters.zeal")}, ${character.personality.zeal}`);
  return rows;
}

/** Titles held, roles and former titles. */
function officeRows(sheet: CharacterSheet, t: TFunction): string[] {
  const { character, getTitleEntityName, getRoleEntityName } = sheet;
  const rows: string[] = [];
  // Titles
  if (character.titles && character.titles.length > 0) {
    rows.push(t("characters.titles"));
    character.titles.forEach(titleHolding => {
      const entityName = getTitleEntityName(titleHolding);
      rows.push(
        `${t("characters.titleOf", { title: getCharacterTitleLabel(titleHolding.title), entity: entityName })}, ${titleHolding.landed ? t("characters.landed") : ""} ${titleHolding.startYear ? t("characters.since", { year: titleHolding.startYear }) : ""}`
      );
    });
  }

  if (character.roles && character.roles.length > 0) {
    rows.push(t("characters.roles"));
    character.roles.forEach(role => {
      rows.push(`${getCharacterRoleLabel(role)}, ${getRoleEntityName(role)}`);
    });
  }

  if (character.pastTitles && character.pastTitles.length > 0) {
    rows.push(t("characters.pastTitles"));
    character.pastTitles.forEach(titleHolding => {
      const entityName = getTitleEntityName(titleHolding);
      let titleStr = `${t("characters.titleOf", { title: getCharacterTitleLabel(titleHolding.title), entity: entityName })}, ${titleHolding.startYear ?? "?"} - ${titleHolding.endYear ?? "?"}`;
      if (titleHolding.reason) titleStr += ` (${formatTitleEndReason(titleHolding.reason, t, titleHolding.reasonKey)})`;
      rows.push(titleStr);
    });
  }
  return rows;
}
