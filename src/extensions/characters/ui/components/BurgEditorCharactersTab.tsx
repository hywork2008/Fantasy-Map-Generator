import type { FC } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { generateBurgResidents } from "@/extensions/characters/characterPopulation";
import { getCharacters, getMapCulturesSet } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { getCharacterRoleLabel, getCharacterTitleLabel } from "@/extensions/characters/utils/characterLabels";
import { openDialog, useBurgEditorState } from "@/extensions/hostUi";

/** Lists living characters whose current location is the burg open in Edit Burg. */
export function getBurgResidents(characters: readonly Character[], burgId: number | undefined): Character[] {
  if (burgId === undefined) return [];

  return characters
    .filter(character => !character.dead && character.location === burgId)
    .toSorted((left, right) => left.name.localeCompare(right.name) || left.i - right.i);
}

function getOccupation(character: Character): string {
  const title = character.titles[0];
  if (title) return getCharacterTitleLabel(title.title);

  const role = character.roles?.[0];
  return role ? getCharacterRoleLabel(role) : "Unassigned";
}

/** Character roster for the burg currently open in the host's Edit Burg dialog. */
export const BurgEditorCharactersTab: FC = () => {
  const { t } = useTranslation();
  const burgId = useBurgEditorState(state => state.burgData?.id);
  const culturesSet = getMapCulturesSet();
  const [count, setCount] = useState(5);
  // Characters mutate in place during simulation; this subscription keeps the tab current.
  useCharactersUiState(state => state.refreshToken);
  const openCharacterDetails = useCharactersUiState(state => state.openCharacterDetails);
  const residents = getBurgResidents(getCharacters(), burgId);

  const handleCharacterClick = (characterId: number): void => {
    openCharacterDetails(characterId);
    openDialog("characterDetails");
  };

  const handleGenerateResidents = (): void => {
    if (burgId === undefined) return;
    const created = generateBurgResidents({
      burgId,
      count,
      isFantasy: culturesSet.toLowerCase().includes("fantasy")
    });
    if (created.length) useCharactersUiState.getState().bumpRefreshToken();
  };

  return (
    <div id="burgCharactersTab">
      <div style={{ alignItems: "end", display: "flex", gap: 8, marginBottom: 8 }}>
        <label htmlFor="burgResidentCount">
          {t("extensions.burgEditorCharactersTab.generateResidents")}
          <input
            id="burgResidentCount"
            type="number"
            min="1"
            max="100"
            value={count}
            onChange={event => setCount(Math.max(1, Math.min(100, Math.floor(Number(event.target.value) || 1))))}
            style={{ marginLeft: 5, width: 58 }}
          />
        </label>
        <button type="button" onClick={handleGenerateResidents} disabled={burgId === undefined}>
          {t("extensions.burgEditorCharactersTab.generate")}
        </button>
      </div>
      {residents.length ? (
        <table id="burgCharactersTable" className="fmg-table">
          <thead>
            <tr>
              <th scope="col">{t("extensions.burgEditorCharactersTab.name")}</th>
              <th scope="col">{t("extensions.burgEditorCharactersTab.occupation")}</th>
            </tr>
          </thead>
          <tbody>
            {residents.map(character => (
              <tr key={character.i}>
                <td>
                  <button
                    type="button"
                    className="link"
                    data-tip={t("extensions.burgEditorCharactersTab.openCharacterDetails")}
                    onClick={() => handleCharacterClick(character.i)}
                  >
                    {character.name}
                  </button>
                </td>
                <td>{getOccupation(character)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div role="status">{t("extensions.burgEditorCharactersTab.noCharactersCurrentlyStaying")}</div>
      )}
    </div>
  );
};
