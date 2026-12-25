import { useTranslation } from "react-i18next";
import {
  CHARACTER_SKILL_KEYS,
  effectiveDemonSecretSkill,
  effectiveOvertDemonSkill
} from "@/extensions/characters/demonExperience";
import { RadarChart } from "@/extensions/characters/ui/components/charts/RadarChart";
import { SpecializationPanel } from "@/extensions/characters/ui/components/SpecializationPanel";
import type { CharacterSheet } from "./characterSheet";

/** The skill radar, with a Demon's secret skills behind the cover's, and the specializations. */
export function SkillsTab({ sheet }: { sheet: CharacterSheet }) {
  const { t } = useTranslation();
  const { character, demonIdentity } = sheet;
  return (
    <div>
      {character.skills ? (
        <RadarChart
          data={CHARACTER_SKILL_KEYS.map(skill => ({
            axis: t(`characters.${skill}`),
            value: character.demonDominion ? effectiveOvertDemonSkill(character, skill) : character.skills[skill]
          }))}
          overlayData={
            demonIdentity
              ? CHARACTER_SKILL_KEYS.map(skill => ({
                  axis: t(`characters.${skill}`),
                  value: effectiveDemonSecretSkill(character, skill)
                }))
              : undefined
          }
        />
      ) : (
        <p>{t("characters.noSkills")}</p>
      )}
      <SpecializationPanel key={character.i} character={character} />
    </div>
  );
}
