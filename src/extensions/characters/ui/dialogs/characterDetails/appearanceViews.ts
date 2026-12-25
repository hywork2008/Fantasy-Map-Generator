import type { TFunction } from "i18next";
import { attractiveness, resolveAttractivenessObserver } from "@/extensions/characters/appearance";
import type { Character, DemonIdentity } from "@/extensions/characters/characterTypes";
import { militaryStanding, officeSphereVisibility, reputationAmong } from "@/extensions/characters/prestige";
import type { CharacterWorld } from "./characterWorld";

/** How strongly the viewer's own kind shapes what they see in the subject. */
function kindKeyOf(view: ReturnType<typeof attractiveness> | null) {
  if (view === null) return null;
  return view.kind === "same_race"
    ? "appearanceToYouKindSameRace"
    : view.kind === "cross_race_aesthetic"
      ? "appearanceToYouKindAesthetic"
      : view.kind === "cross_race_partial"
        ? "appearanceToYouKindPartial"
        : "appearanceToYouKindAlien";
}

/** Looks and standing as they are, and as the player's character sees them. */
export function readAppearanceViews(
  character: Character,
  playerCharacterId: number | null,
  demonIdentity: DemonIdentity | undefined,
  world: CharacterWorld,
  t: TFunction
) {
  const { characters, races } = world;
  // Player-viewpoint beauty: observer = focus PC, subject = this sheet (hidden for self / no PC).
  const playerCharacter =
    playerCharacterId !== null && playerCharacterId !== character.i
      ? characters.find(c => c.i === playerCharacterId)
      : undefined;
  const playerObserver = playerCharacter ? resolveAttractivenessObserver(playerCharacter, races) : undefined;
  const viewFromPlayer = playerObserver ? attractiveness(playerObserver, character) : null;
  const appearanceToYouKindKey = kindKeyOf(viewFromPlayer);

  const militaryVis = officeSphereVisibility(character, "military");
  const armyStanding = militaryStanding(character);
  const foreignReputation =
    playerCharacter && playerCharacter.state !== character.state
      ? reputationAmong(character, playerCharacter.state)
      : null;

  const looks = character.looks;
  const demonTrueForm = character.demonInfiltration?.trueForm;
  const demonTrueLooks = demonTrueForm?.looks;
  const demonSubject = demonTrueForm
    ? {
        race: demonIdentity?.race ?? races?.find(r => r.key === "demon")?.i ?? 4,
        culture: demonIdentity?.culture ?? character.culture,
        looks: demonTrueLooks,
        appearance: demonTrueForm.appearance
      }
    : null;
  const demonViewFromPlayer = playerObserver && demonSubject ? attractiveness(playerObserver, demonSubject) : null;
  const demonAppearanceToYouKindKey = kindKeyOf(demonViewFromPlayer);
  const demonIdentityReplacements = character.demonInfiltration?.identityReplacements ?? [];
  const formatDemonIdentityReplacement = (replacement: (typeof demonIdentityReplacements)[number]) =>
    t("characters.demonIdentityReplacement", {
      year: replacement.year,
      previousCover: replacement.previousCoverName,
      victimName: replacement.victimName,
      victimId: replacement.victimId
    });
  const demonTrueHorns =
    demonTrueForm?.raceAppearance?.kind === "demon"
      ? t("characters.demonHorns", { animal: demonTrueForm.raceAppearance.hornAnimal })
      : t("characters.notAvailable");

  return {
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
    formatDemonIdentityReplacement
  };
}
