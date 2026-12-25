import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { Character } from "@/extensions/characters/characterTypes";
import { RadarChart } from "@/extensions/characters/ui/components/charts/RadarChart";
import { PersonalityFlavorTabs } from "@/extensions/characters/ui/components/PersonalityFlavorTabs";
import type { CharacterSheet } from "./characterSheet";

function personalityAxes(personality: Character["personality"], t: TFunction) {
  return [
    { axis: t("characters.boldness"), value: personality.boldness },
    { axis: t("characters.compassion"), value: personality.compassion },
    { axis: t("characters.confidence"), value: personality.confidence ?? 0 },
    { axis: t("characters.energy"), value: personality.energy },
    { axis: t("characters.greed"), value: personality.greed },
    { axis: t("characters.guile"), value: personality.guile },
    { axis: t("characters.honor"), value: personality.honor },
    { axis: t("characters.piety"), value: personality.piety },
    { axis: t("characters.rationality"), value: personality.rationality },
    { axis: t("characters.sociability"), value: personality.sociability },
    { axis: t("characters.vengefulness"), value: personality.vengefulness },
    { axis: t("characters.zeal"), value: personality.zeal }
  ];
}

/** The personality radar, with a Demon's true one behind the cover's, and what it means in words. */
export function PersonalityTab({ sheet }: { sheet: CharacterSheet }) {
  const { t } = useTranslation();
  const { character, cultures, demonIdentity } = sheet;
  return (
    <div>
      {character.personality ? (
        <>
          <RadarChart
            data={personalityAxes(character.personality, t)}
            overlayData={demonIdentity ? personalityAxes(demonIdentity.personality, t) : undefined}
          />
          <PersonalityFlavorTabs
            key={character.i}
            character={character}
            norms={cultures.find(culture => culture.i === character.culture)?.romanceNorms}
          />
        </>
      ) : (
        <p>{t("characters.noPersonality")}</p>
      )}
    </div>
  );
}
