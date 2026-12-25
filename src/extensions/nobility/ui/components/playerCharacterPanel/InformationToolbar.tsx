import type React from "react";
import { useTranslation } from "react-i18next";
import type { PrepTemplateId } from "@/extensions/characters/adventurerTemplates";
import { PREP_TEMPLATES } from "@/extensions/characters/adventurerTemplates";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { applyPrepTemplateSkills } from "@/extensions/economy/generators/prepTemplateSkills";
import { tip } from "@/extensions/hostServices";
import { openDialog } from "@/extensions/hostUi";
import { getApi, getWorldContext } from "@/extensions/nobility/nobilityContext";
import { isEconomyEnabled } from "./economyCommand";

const CHARACTERS_EXTENSION_ID = "characters";

/** Information / inspection and kit — not world actions. */
export const InformationToolbar: React.FC<{ playerCharacterId: number | null; hasCharacter: boolean }> = ({
  playerCharacterId,
  hasCharacter
}) => {
  const { t } = useTranslation();
  const openCharacterDetails = useCharactersUiState(state => state.openCharacterDetails);
  const requestDetailsTab = useCharactersUiState(state => state.requestDetailsTab);

  const handleOpenDetails = () => {
    if (playerCharacterId === null) return;
    openCharacterDetails(playerCharacterId);
    openDialog("characterDetails");
  };

  const handlePrepare = () => {
    if (playerCharacterId === null) return;
    requestDetailsTab("loadout");
    openCharacterDetails(playerCharacterId);
    openDialog("characterDetails");
  };

  const handleApplyPrepTemplate = (templateId: PrepTemplateId) => {
    if (playerCharacterId === null) return;
    const { pack } = getWorldContext();
    const character = pack.characters?.find(c => c.i === playerCharacterId);
    if (!character || character.dead) {
      tip(t("messages.playerCharacterPanel.cannotKitCharacter"), false, "error");
      return;
    }

    try {
      const result = getApi().dispatchExtensionCommand({
        extensionId: CHARACTERS_EXTENSION_ID,
        name: "applyPrepTemplate",
        payload: { characterId: playerCharacterId, templateId }
      });
      if (!result) {
        tip(t("messages.playerCharacterPanel.enableCharactersExtensionApply"), false, "error");
        return;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      tip(message, false, "error");
      return;
    }

    if (isEconomyEnabled()) {
      applyPrepTemplateSkills(character, templateId);
    }

    const def = PREP_TEMPLATES.find(t => t.id === templateId);
    tip(t("messages.playerCharacterPanel.appliedPrepKit", { value: def?.label ?? templateId }), false, "success");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  return (
    <div
      className="pcp-actions"
      role="toolbar"
      aria-label={t("extensions.playerCharacterPanel.playerCharacterInformation")}
    >
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.openCharacterDetails")}
        disabled={!hasCharacter}
        onClick={handleOpenDetails}
      >
        {t("extensions.playerCharacterPanel.characterDetails")}
      </button>
      <button
        type="button"
        className="pcp-action"
        data-tip={t("extensions.playerCharacterPanel.openLoadoutTabEquip")}
        disabled={!hasCharacter}
        onClick={handlePrepare}
      >
        {t("extensions.playerCharacterPanel.prepare")}
      </button>
      <select
        className="pcp-action"
        aria-label={t("extensions.playerCharacterPanel.applyAdventurerPrepTemplate")}
        data-tip={t("extensions.playerCharacterPanel.rearrangeCharacterSKit")}
        disabled={!hasCharacter}
        defaultValue=""
        onChange={event => {
          const id = event.target.value as PrepTemplateId | "";
          event.target.value = "";
          if (id) handleApplyPrepTemplate(id);
        }}
      >
        <option value="" disabled>
          {t("extensions.playerCharacterPanel.prepKit")}
        </option>
        {PREP_TEMPLATES.map(t => (
          <option key={t.id} value={t.id} title={t.description}>
            {t.label}
          </option>
        ))}
      </select>
    </div>
  );
};
