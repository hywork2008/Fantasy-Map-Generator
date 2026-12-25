import { useTranslation } from "react-i18next";
import { dnd5ePreset, getDnd5eAbilityModifier } from "@/extensions/characters/abilityPresets";
import { getAbilityValue } from "@/extensions/characters/personFactory";
import type { CharacterSheet } from "./characterSheet";

/** Ability scores and modifiers. */
export function Dnd5eTab({ sheet }: { sheet: CharacterSheet }) {
  const { t } = useTranslation();
  const { character } = sheet;
  return (
    <div>
      <h4>{t("characters.dnd5e")}</h4>
      <table className="fmg-table character-details__table">
        <thead>
          <tr>
            <th>{t("characters.ability")}</th>
            <th>{t("characters.abilityScore")}</th>
            <th>{t("characters.abilityModifier")}</th>
          </tr>
        </thead>
        <tbody>
          {dnd5ePreset.stats.map(stat => {
            const score = getAbilityValue(character, stat.key) ?? stat.default;
            const modifier = getDnd5eAbilityModifier(score);
            return (
              <tr key={stat.key}>
                <th scope="row">
                  {stat.label} ({stat.key})
                </th>
                <td>{score}</td>
                <td>{modifier >= 0 ? `+${modifier}` : modifier}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
