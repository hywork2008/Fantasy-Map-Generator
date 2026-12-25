import { useTranslation } from "react-i18next";
import type { CharacterSheet } from "./characterSheet";
import { getAffinityText } from "./socialTies";

/** States married into; shown under every tab. */
export function DynasticTies({ sheet }: { sheet: CharacterSheet }) {
  const { t } = useTranslation();
  const { character, states } = sheet;
  if (!character.marriages?.length) return null;
  return (
    <>
      <h3>{t("characters.dynasticTies")}</h3>
      <ul>
        {character.marriages.map(stateId => (
          <li key={`m-${stateId}`}>
            {t("characters.marriedInto", { state: states[stateId]?.name ?? t("characters.unknown") })}
          </li>
        ))}
      </ul>
    </>
  );
}

/** What each State thinks of a ruler. */
export function StateAffinitiesTab({ sheet }: { sheet: CharacterSheet }) {
  const { t } = useTranslation();
  const { character, states } = sheet;
  return (
    <>
      <h3>{t("characters.stateAffinities")}</h3>
      {character.affinities && Object.keys(character.affinities).length > 0 ? (
        <ul>
          {Object.entries(character.affinities).map(([stateIdStr, score]) => {
            const stateId = Number(stateIdStr);
            const state = states[stateId];
            if (!state || state.removed) return null;

            const text = getAffinityText(score, t);
            return (
              <li key={`aff-${stateId}`}>
                <strong>{state.name}:</strong> {t("characters.affinity", { score, affinity: text })}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{t("characters.noAffinities")}</p>
      )}
    </>
  );
}
