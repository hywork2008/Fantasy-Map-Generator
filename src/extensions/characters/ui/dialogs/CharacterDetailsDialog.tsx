import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { dnd5ePreset } from "@/extensions/characters/abilityPresets";
import { inferRoleClass } from "@/extensions/characters/backstoryProfile";
import { getCharacters, getSelectedAbilityPreset, getWorldContext } from "@/extensions/characters/charactersContext";
import { setPlayerCharacter } from "@/extensions/characters/controllers/playerCharacter";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { getCharacterEpithetSuffix } from "@/extensions/characters/utils/characterLabels";
import { closeDialog, Dialog, openDialog, useDialogState } from "@/extensions/hostUi";
import { BackstoryTab } from "./characterDetails/BackstoryTab";
import { CraftSkillsTab } from "./characterDetails/CraftSkillsTab";
import { readCharacterSheet } from "./characterDetails/characterSheet";
import type { CraftSkillCategory } from "./characterDetails/craftSkillCatalog";
import { Dnd5eTab } from "./characterDetails/Dnd5eTab";
import { downloadCharacterCsv } from "./characterDetails/detailsCsv";
import { readGoodsById } from "./characterDetails/economyReadings";
import { InventoryTab } from "./characterDetails/InventoryTab";
import { LoadoutTab } from "./characterDetails/LoadoutTab";
import { PersonalInformation } from "./characterDetails/PersonalInformation";
import { PersonalityTab } from "./characterDetails/PersonalityTab";
import { ProfileTab } from "./characterDetails/ProfileTab";
import { RelationshipsTab } from "./characterDetails/RelationshipsTab";
import { SkillsTab } from "./characterDetails/SkillsTab";
import { DynasticTies, StateAffinitiesTab } from "./characterDetails/StateTies";
import { type CharacterDetailsTab, TabBar } from "./characterDetails/TabBar";
import { useCharacterItemChanges } from "./characterDetails/useCharacterItemChanges";
import { useLoadoutCommands } from "./characterDetails/useLoadoutCommands";

export type { CraftSkillDomain } from "./characterDetails/craftSkillCatalog";

export const CharacterDetailsDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("characterDetails"));
  const selectedCharacterId = useCharactersUiState(state => state.selectedCharacterId);
  const detailsHistory = useCharactersUiState(state => state.detailsHistory);
  const detailsHistoryIndex = useCharactersUiState(state => state.detailsHistoryIndex);
  const pushCharacterDetails = useCharactersUiState(state => state.pushCharacterDetails);
  const goBackCharacterDetails = useCharactersUiState(state => state.goBackCharacterDetails);
  const goForwardCharacterDetails = useCharactersUiState(state => state.goForwardCharacterDetails);
  const clearCharacterDetailsHistory = useCharactersUiState(state => state.clearCharacterDetailsHistory);
  const consumePendingDetailsTab = useCharactersUiState(state => state.consumePendingDetailsTab);
  useCharactersUiState(state => state.refreshToken);
  const playerCharacterId = usePlayerCharacterState(state => state.playerCharacterId);
  const [activeTab, setActiveTab] = useState<CharacterDetailsTab>("skills");
  const [craftCategory, setCraftCategory] = useState<CraftSkillCategory>("all");

  // Honor one-shot tab requests (e.g. PC panel Prepare → Loadout).
  useEffect(() => {
    if (!isOpen) return;
    const requested = consumePendingDetailsTab();
    if (requested) setActiveTab(requested);
  }, [isOpen, consumePendingDetailsTab]);

  useCharacterItemChanges(selectedCharacterId);

  // Clear browsing history whenever the dialog is closed (X, close-all, or programmatic).
  useEffect(() => {
    if (!isOpen) clearCharacterDetailsHistory();
  }, [isOpen, clearCharacterDetailsHistory]);

  const { pack } = getWorldContext();
  const character = getCharacters().find(c => c.i === selectedCharacterId);
  const goodById = useMemo(() => readGoodsById(pack), [pack]);
  const loadoutCommands = useLoadoutCommands(character);
  const hasStateAffinitiesTab = character ? inferRoleClass(character) === "ruler" : false;
  const hasDnd5eTab = getSelectedAbilityPreset().id === dnd5ePreset.id;

  useEffect(() => {
    if (hasDnd5eTab && activeTab !== "dnd5e") {
      setActiveTab("dnd5e");
    } else if ((!hasDnd5eTab && activeTab === "dnd5e") || (activeTab === "stateAffinities" && !hasStateAffinitiesTab)) {
      setActiveTab("skills");
    }
  }, [activeTab, hasDnd5eTab, hasStateAffinitiesTab]);

  if (!isOpen || !character) {
    return null;
  }

  const sheet = readCharacterSheet(character, playerCharacterId, t);
  const canGoBack = detailsHistoryIndex > 0;
  const canGoForward = detailsHistoryIndex >= 0 && detailsHistoryIndex < detailsHistory.length - 1;

  const isCurrentPlayer = playerCharacterId === character.i;
  const canSetAsPlayer = !character.dead && !isCurrentPlayer;

  const handleClose = () => {
    closeDialog("characterDetails");
    // History is cleared by the isOpen effect above.
  };

  const handleSetAsPlayerCharacter = () => {
    if (!canSetAsPlayer) return;
    setPlayerCharacter(character.i);
  };

  const handleOpenLinkedCharacter = (id: number) => {
    if (id === character.i) return;
    pushCharacterDetails(id);
  };

  const dialogButtons: Array<{ label: string; onClick: () => void; disabled?: boolean }> = [
    {
      label: t("characters.historyBack"),
      onClick: () => goBackCharacterDetails(),
      disabled: !canGoBack
    },
    {
      label: t("characters.historyForward"),
      onClick: () => goForwardCharacterDetails(),
      disabled: !canGoForward
    }
  ];
  if (canSetAsPlayer) {
    dialogButtons.push({
      label: t("characters.setAsPlayer"),
      onClick: handleSetAsPlayerCharacter
    });
  }
  dialogButtons.push({
    label: t("characters.downloadCsv"),
    onClick: () => downloadCharacterCsv(sheet, hasDnd5eTab, t)
  });

  return (
    <Dialog
      isOpen={isOpen}
      title={t("characters.dialogTitle", {
        name: `${character.name}${getCharacterEpithetSuffix(character)}`
      })}
      onClose={handleClose}
      buttons={dialogButtons}
    >
      <div id="characterDetailsContainer" style={{ padding: "10px" }}>
        {character.rosterSlotId && (
          <button
            type="button"
            onClick={() => {
              useCharactersUiState.getState().setRosterFocus(character.rosterSlotId!);
              openDialog("charactersOverview");
            }}
          >
            {t("roster.openRoster")}
          </button>
        )}
        <PersonalInformation sheet={sheet} />

        <TabBar
          activeTab={activeTab}
          onSelect={setActiveTab}
          hasDnd5e={hasDnd5eTab}
          hasStateAffinities={hasStateAffinitiesTab}
        />

        {!hasDnd5eTab && activeTab === "profile" ? <ProfileTab sheet={sheet} /> : null}
        {activeTab === "skills" && <SkillsTab sheet={sheet} />}
        {hasDnd5eTab && activeTab === "dnd5e" ? <Dnd5eTab sheet={sheet} /> : null}
        {activeTab === "craftSkills" && (
          <CraftSkillsTab character={character} craftCategory={craftCategory} onSelectCategory={setCraftCategory} />
        )}
        {activeTab === "personality" && <PersonalityTab sheet={sheet} />}
        {activeTab === "loadout" && <LoadoutTab character={character} goodById={goodById} commands={loadoutCommands} />}
        {activeTab === "inventory" && <InventoryTab character={character} commands={loadoutCommands} />}
        <DynasticTies sheet={sheet} />
        {hasStateAffinitiesTab && activeTab === "stateAffinities" && <StateAffinitiesTab sheet={sheet} />}
        {activeTab === "backstory" && <BackstoryTab sheet={sheet} onOpenCharacter={handleOpenLinkedCharacter} />}
        {activeTab === "relationships" && (
          <RelationshipsTab sheet={sheet} onOpenCharacter={handleOpenLinkedCharacter} />
        )}
      </div>
    </Dialog>
  );
};
