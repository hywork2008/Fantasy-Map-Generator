import type React from "react";
import { useEffect, useMemo } from "react";
import { formatCharacterAge } from "@/extensions/characters/characterAge";
import { getCharacters, getViewApi, getWorldContext } from "@/extensions/characters/charactersContext";
import { selectRandomPlayerCharacter } from "@/extensions/characters/controllers/playerCharacter";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import {
  getCharacterEpithetSuffix,
  getCharacterRoleLabel,
  getCharacterTitleLabel
} from "@/extensions/characters/utils/characterLabels";
import { Dialog, isDialogOpen, openDialog } from "@/extensions/hostUi";
import { useExtensionState } from "@/store/extensionState";
import "./playerCharacterPanel.css";
import { useTranslation } from "react-i18next";

function characterPosition(character: ReturnType<typeof getCharacters>[number]): string {
  const title = character.titles[0];
  if (title) return getCharacterTitleLabel(title.title);
  const role = character.roles?.[0];
  return role ? getCharacterRoleLabel(role) : "Unassigned";
}

/** Always-visible, Characters-owned top-right player focus panel. */
export const PlayerCharacterPanel: React.FC = () => {
  const { t } = useTranslation();
  const playerCharacterId = usePlayerCharacterState(state => state.playerCharacterId);
  const refreshToken = usePlayerCharacterState(state => state.refreshToken);
  const economyEnabled = useExtensionState(state => state.enabledExtensions.economy === true);
  const openCharacterDetails = useCharactersUiState(state => state.openCharacterDetails);

  // Character data changes in place, hence the explicit refresh token dependency.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see comment above
  const character = useMemo(
    () =>
      playerCharacterId === null ? undefined : getCharacters().find(candidate => candidate.i === playerCharacterId),
    [playerCharacterId, refreshToken]
  );
  const location = character?.location === undefined ? undefined : getWorldContext().pack.burgs?.[character.location];

  useEffect(() => {
    const onKitChanged = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : undefined;
      if (!detail || typeof detail !== "object") return;
      if ((detail as { characterId?: unknown }).characterId === playerCharacterId) {
        usePlayerCharacterState.getState().bumpRefreshToken();
      }
    };
    document.addEventListener("fmg:character-inventory-changed", onKitChanged);
    return () => document.removeEventListener("fmg:character-inventory-changed", onKitChanged);
  }, [playerCharacterId]);

  const handleOpenDetails = (): void => {
    if (!character) return;
    openCharacterDetails(character.i);
    openDialog("characterDetails");
  };

  const handleCreate = (): void => openDialog("playerCharacter");

  const handleSelectRandomCharacter = (): void => {
    const selectedId = selectRandomPlayerCharacter({ excludeCurrent: true });
    if (selectedId !== null && isDialogOpen("characterDetails")) {
      openCharacterDetails(selectedId);
    }
  };

  const handleZoomToLocation = (): void => {
    if (!location) return;
    getViewApi().zoomTo(location.x, location.y, 20, 2000);
  };

  return (
    <Dialog
      isOpen
      title={t("extensions.playerCharacterPanel.playerCharacter")}
      showCloseAllDialogsButton={false}
      className="player-character-panel"
    >
      {character && !character.dead ? (
        <>
          <div className="pcp-content">
            <div className="pcp-name-row">
              <h2 className="pcp-name">
                {character.name}
                {getCharacterEpithetSuffix(character)}
              </h2>
              <button
                type="button"
                className="icon-cw"
                data-tip={t("extensions.playerCharacterPanel.selectDifferentRandomCharacter")}
                aria-label={t("extensions.playerCharacterPanel.selectDifferentRandomCharacter")}
                onClick={handleSelectRandomCharacter}
              />
            </div>
            <dl className="pcp-fields">
              <dt>{t("extensions.playerCharacterPanel.role")}</dt>
              <dd>{characterPosition(character)}</dd>
              <dt>{t("extensions.playerCharacterPanel.location")}</dt>
              <dd className="pcp-location" title={location?.name ?? t("extensions.playerCharacterPanel.unknown")}>
                {location ? (
                  <>
                    <span
                      data-tip={t("extensions.playerCharacterPanel.clickZoomIntoView")}
                      className="icon-dot-circled pointer"
                      onClick={handleZoomToLocation}
                    />
                    <span className="pcp-location-label">{location.name}</span>
                  </>
                ) : (
                  t("extensions.playerCharacterPanel.unknown")
                )}
              </dd>
              <dt>{t("extensions.playerCharacterPanel.age")}</dt>
              <dd>{formatCharacterAge(character)}</dd>
              <dt>{t("extensions.playerCharacterPanel.wealth")}</dt>
              <dd>{Math.round(character.wealth ?? 0)}</dd>
            </dl>
          </div>
          <div className="pcp-actions">
            <button type="button" className="pcp-action" onClick={handleOpenDetails}>
              {t("extensions.playerCharacterPanel.characterDetails")}
            </button>
            {economyEnabled ? (
              <button
                type="button"
                className="pcp-action"
                data-tip={t("extensions.playerCharacterPanel.buySinglePiecesRecorded")}
                onClick={() => {
                  document.dispatchEvent(
                    new CustomEvent("fmg:open-outfitter", { detail: { characterId: character.i } })
                  );
                }}
              >
                {t("extensions.playerCharacterPanel.outfitter")}
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <div className="pcp-empty">
          <p>{t("extensions.playerCharacterPanel.noPlayerCharacterSelected")}</p>
          <button type="button" className="pcp-action" onClick={handleCreate}>
            {t("extensions.playerCharacterPanel.createPlayerCharacter")}
          </button>
        </div>
      )}
    </Dialog>
  );
};
