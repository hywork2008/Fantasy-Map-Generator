import type React from "react";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { statesEditorActions } from "@/controllers/states-editor";
import { useStatesEditorState } from "@/store/statesEditorState";
import { IconButton } from "@/ui/components/IconButton";
import { Dialog } from "./Dialog";
import { useDialogStoreEntry } from "./useDialogStoreEntry";

export const StateNameEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const nameEditor = useStatesEditorState(state => state.nameEditor);
  useDialogStoreEntry("stateNameEditor", !!nameEditor, statesEditorActions.nameEditorClose);

  const handleAddFormClick = useCallback(() => {
    if (!nameEditor) return;
    if (nameEditor.isCustomFormMode && nameEditor.customFormInput) {
      statesEditorActions.nameEditorUpdate({
        formName: nameEditor.customFormInput,
        isCustomFormMode: false,
        customFormInput: ""
      });
    } else {
      statesEditorActions.nameEditorUpdate({
        isCustomFormMode: !nameEditor.isCustomFormMode,
        customFormInput: ""
      });
    }
  }, [nameEditor]);

  if (!nameEditor) return null;

  const { shortName, formName, fullName, isCustomFormMode, customFormInput, updateLabel } = nameEditor;

  return (
    <Dialog
      isOpen={true}
      title={t("dialogs.titles.changeStateName")}
      onClose={statesEditorActions.nameEditorClose}
      buttons={[
        { label: t("common.apply"), onClick: statesEditorActions.nameEditorApply },
        { label: t("common.cancel"), onClick: statesEditorActions.nameEditorClose }
      ]}
    >
      <div id="stateNameEditorContainer">
        <table className="fmg-table fmg-property-table">
          <tbody>
            <tr>
              <th scope="row">ID:</th>
              <td id="stateNameEditorId">{nameEditor.stateId}</td>
            </tr>
            <tr>
              <th scope="row">
                <label htmlFor="stateShortNameInput" data-tip={t("dialogs.stateNameEditor.stateShortName")}>
                  {t("dialogs.stateNameEditor.shortName")}
                </label>
              </th>
              <td>
                <input
                  id="stateShortNameInput"
                  data-tip={t("dialogs.stateNameEditor.typeToChangeThe")}
                  autoCorrect="off"
                  spellCheck={false}
                  value={shortName}
                  onChange={e => statesEditorActions.nameEditorUpdate({ shortName: e.target.value })}
                />
                <span data-tip={t("dialogs.stateNameEditor.speakTheNameYou")} className="speaker">
                  🔊
                </span>
                <IconButton
                  data-tip={t("dialogs.stateNameEditor.generateCultureSpecificName")}
                  className="icon-book pointer"
                  onClick={statesEditorActions.nameEditorGenerateShortCulture}
                />
                <IconButton
                  data-tip={t("dialogs.stateNameEditor.generateRandomName")}
                  className="icon-globe pointer"
                  onClick={statesEditorActions.nameEditorGenerateShortRandom}
                />
              </td>
            </tr>

            <tr data-tip={t("dialogs.stateNameEditor.selectFormName")}>
              <th scope="row">
                <label htmlFor="stateFormNameInput" data-tip={t("dialogs.stateNameEditor.stateFormName")}>
                  {t("dialogs.stateNameEditor.formName")}
                </label>
              </th>
              <td>
                {isCustomFormMode ? (
                  <input
                    id="stateFormNameInput"
                    placeholder={t("dialogs.stateNameEditor.typeFormName")}
                    data-tip={t("dialogs.stateNameEditor.enterCustomFormName")}
                    value={customFormInput}
                    onChange={e => statesEditorActions.nameEditorUpdate({ customFormInput: e.target.value })}
                  />
                ) : (
                  <select
                    id="stateFormNameInput"
                    value={formName}
                    onChange={e => statesEditorActions.nameEditorUpdate({ formName: e.target.value })}
                  >
                    <option value="">{t("dialogs.stateNameEditor.blank")}</option>
                    <optgroup label={t("formNames.stateGroups.monarchy")}>
                      <option value="Beylik">{t("formNames.state.beylik")}</option>
                      <option value="Despotate">{t("formNames.state.despotate")}</option>
                      <option value="Dominion">{t("formNames.state.dominion")}</option>
                      <option value="Duchy">{t("formNames.state.duchy")}</option>
                      <option value="Emirate">{t("formNames.state.emirate")}</option>
                      <option value="Empire">{t("formNames.state.empire")}</option>
                      <option value="Horde">{t("formNames.state.horde")}</option>
                      <option value="Grand Duchy">{t("formNames.state.grandDuchy")}</option>
                      <option value="Heptarchy">{t("formNames.state.heptarchy")}</option>
                      <option value="Khaganate">{t("formNames.state.khaganate")}</option>
                      <option value="Khanate">{t("formNames.state.khanate")}</option>
                      <option value="Kingdom">{t("formNames.state.kingdom")}</option>
                      <option value="Marches">{t("formNames.state.marches")}</option>
                      <option value="Principality">{t("formNames.state.principality")}</option>
                      <option value="Satrapy">{t("formNames.state.satrapy")}</option>
                      <option value="Shogunate">{t("formNames.state.shogunate")}</option>
                      <option value="Sultanate">{t("formNames.state.sultanate")}</option>
                      <option value="Tsardom">{t("formNames.state.tsardom")}</option>
                      <option value="Ulus">{t("formNames.state.ulus")}</option>
                      <option value="Viceroyalty">{t("formNames.state.viceroyalty")}</option>
                    </optgroup>
                    <optgroup label={t("formNames.stateGroups.republic")}>
                      <option value="Chancellery">{t("formNames.state.chancellery")}</option>
                      <option value="City-state">{t("formNames.state.cityState")}</option>
                      <option value="Diarchy">{t("formNames.state.diarchy")}</option>
                      <option value="Federation">{t("formNames.state.federation")}</option>
                      <option value="Free City">{t("formNames.state.freeCity")}</option>
                      <option value="Most Serene Republic">{t("formNames.state.mostSereneRepublic")}</option>
                      <option value="Oligarchy">{t("formNames.state.oligarchy")}</option>
                      <option value="Protectorate">{t("formNames.state.protectorate")}</option>
                      <option value="Republic">{t("formNames.state.republic")}</option>
                      <option value="Tetrarchy">{t("formNames.state.tetrarchy")}</option>
                      <option value="Trade Company">{t("formNames.state.tradeCompany")}</option>
                      <option value="Triumvirate">{t("formNames.state.triumvirate")}</option>
                    </optgroup>
                    <optgroup label={t("formNames.stateGroups.union")}>
                      <option value="Confederacy">{t("formNames.state.confederacy")}</option>
                      <option value="Confederation">{t("formNames.state.confederation")}</option>
                      <option value="Conglomerate">{t("formNames.state.conglomerate")}</option>
                      <option value="Commonwealth">{t("formNames.state.commonwealth")}</option>
                      <option value="League">{t("formNames.state.league")}</option>
                      <option value="Union">{t("formNames.state.union")}</option>
                      <option value="United Hordes">{t("formNames.state.unitedHordes")}</option>
                      <option value="United Kingdom">{t("formNames.state.unitedKingdom")}</option>
                      <option value="United Provinces">{t("formNames.state.unitedProvinces")}</option>
                      <option value="United Republic">{t("formNames.state.unitedRepublic")}</option>
                      <option value="United States">{t("formNames.state.unitedStates")}</option>
                      <option value="United Tribes">{t("formNames.state.unitedTribes")}</option>
                    </optgroup>
                    <optgroup label={t("formNames.stateGroups.theocracy")}>
                      <option value="Bishopric">{t("formNames.state.bishopric")}</option>
                      <option value="Brotherhood">{t("formNames.state.brotherhood")}</option>
                      <option value="Caliphate">{t("formNames.state.caliphate")}</option>
                      <option value="Diocese">{t("formNames.state.diocese")}</option>
                      <option value="Divine Duchy">{t("formNames.state.divineDuchy")}</option>
                      <option value="Divine Grand Duchy">{t("formNames.state.divineGrandDuchy")}</option>
                      <option value="Divine Principality">{t("formNames.state.divinePrincipality")}</option>
                      <option value="Divine Kingdom">{t("formNames.state.divineKingdom")}</option>
                      <option value="Divine Empire">{t("formNames.state.divineEmpire")}</option>
                      <option value="Eparchy">{t("formNames.state.eparchy")}</option>
                      <option value="Exarchate">{t("formNames.state.exarchate")}</option>
                      <option value="Holy State">{t("formNames.state.holyState")}</option>
                      <option value="Imamah">{t("formNames.state.imamah")}</option>
                      <option value="Patriarchate">{t("formNames.state.patriarchate")}</option>
                      <option value="Theocracy">{t("formNames.state.theocracy")}</option>
                    </optgroup>
                    <optgroup label={t("formNames.stateGroups.anarchy")}>
                      <option value="Commune">{t("formNames.state.commune")}</option>
                      <option value="Community">{t("formNames.state.community")}</option>
                      <option value="Council">{t("formNames.state.council")}</option>
                      <option value="Free Territory">{t("formNames.state.freeTerritory")}</option>
                      <option value="Tribes">{t("formNames.state.tribes")}</option>
                    </optgroup>
                  </select>
                )}
                <IconButton
                  data-tip={t("dialogs.stateNameEditor.clickToAddCustom")}
                  className="icon-plus pointer"
                  onClick={handleAddFormClick}
                />
              </td>
            </tr>

            <tr>
              <th scope="row">
                <label htmlFor="stateFullNameInput" data-tip={t("dialogs.stateNameEditor.stateFullName")}>
                  {t("dialogs.stateNameEditor.fullName")}
                </label>
              </th>
              <td>
                <input
                  id="stateFullNameInput"
                  data-tip={t("dialogs.stateNameEditor.typeToChangeThe2")}
                  autoCorrect="off"
                  spellCheck={false}
                  value={fullName}
                  onChange={e => statesEditorActions.nameEditorUpdate({ fullName: e.target.value })}
                />
                <span data-tip={t("dialogs.stateNameEditor.speakTheNameYou")} className="speaker">
                  🔊
                </span>
                <IconButton
                  data-tip={t("dialogs.stateNameEditor.clickToReGenerate")}
                  className="icon-arrows-cw pointer"
                  onClick={statesEditorActions.nameEditorRegenerateFullName}
                />
              </td>
            </tr>

            <tr data-tip={t("dialogs.stateNameEditor.uncheckToNotUpdate")}>
              <td colSpan={2}>
                <input
                  id="stateNameEditorUpdateLabel"
                  className="checkbox"
                  type="checkbox"
                  checked={updateLabel}
                  onChange={e => statesEditorActions.nameEditorUpdate({ updateLabel: e.target.checked })}
                />
                <label htmlFor="stateNameEditorUpdateLabel" className="checkbox-label">
                  <i>{t("dialogs.stateNameEditor.updateLabelOnApply")}</i>
                </label>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Dialog>
  );
};
