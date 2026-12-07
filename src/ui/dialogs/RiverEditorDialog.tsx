import type React from "react";
import { useTranslation } from "react-i18next";
import { riverEditorActions } from "@/controllers/rivers-editor";
import { getRiverTypeLabel } from "@/i18n/generatedNames";
import { useDialogState } from "@/store/dialogState";
import { useRiverEditorState } from "@/store/riverEditorState";
import { IconButton } from "@/ui/components/IconButton";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const RiverEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("riverEditor"));
  const {
    id,
    name,
    type,
    parent,
    parentOptions,
    basin,
    discharge,
    lengthUI,
    widthUI,
    sourceWidth,
    widthFactor,
    sourceElevation,
    sourceWaterTemperature
  } = useRiverEditorState();

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.riverEditor")} onClose={() => closeDialog("riverEditor")}>
      <div id="riverBody">
        <div>
          <div className="label">ID:</div>
          <span id="riverId">{id}</span>
        </div>
        <div>
          <div className="label">{t("dialogs.riverEditor.name")}</div>
          <IconButton
            id="riverNameCulture"
            data-tip={t("dialogs.riverEditor.generateCultureSpecificName")}
            className="icon-book pointer"
            onClick={riverEditorActions.generateNameCulture}
          ></IconButton>
          <IconButton
            id="riverNameRandom"
            data-tip={t("dialogs.riverEditor.generateRandomNameRiver")}
            className="icon-globe pointer"
            onClick={riverEditorActions.generateNameRandom}
          ></IconButton>
          <input
            id="riverName"
            data-tip={t("dialogs.riverEditor.typeRenameRiver")}
            autoCorrect="off"
            spellCheck="false"
            value={name}
            onChange={e => riverEditorActions.changeName(e.target.value)}
          />
          <span data-tip={t("dialogs.riverEditor.speakNameChangeVoice")} className="speaker">
            🔊
          </span>
        </div>

        <div data-tip={t("dialogs.riverEditor.typeChangeRiverType")}>
          <div className="label">{t("dialogs.riverEditor.type")}</div>
          {/* The generator's English type is shown translated and saved only when the user changes it. */}
          <input
            key={`${id}-${getRiverTypeLabel(type)}`}
            id="riverType"
            autoCorrect="off"
            spellCheck="false"
            defaultValue={getRiverTypeLabel(type)}
            onBlur={e => {
              if (e.target.value !== getRiverTypeLabel(type)) riverEditorActions.changeType(e.target.value);
            }}
          />
        </div>

        <div data-tip={t("dialogs.riverEditor.selectParentRiver")}>
          <div className="label">{t("dialogs.riverEditor.mainstem")}</div>
          <select id="riverMainstem" value={parent} onChange={e => riverEditorActions.changeParent(e.target.value)}>
            {parentOptions.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div data-tip={t("dialogs.riverEditor.riverDrainageBasinWatershed")}>
          <div className="label">{t("dialogs.riverEditor.basin")}</div>
          <input id="riverBasin" disabled value={basin} />
        </div>

        <div data-tip={t("dialogs.riverEditor.riverDischargeFluxPower")}>
          <div className="label">{t("dialogs.riverEditor.discharge")}</div>
          <input id="riverDischarge" disabled value={discharge} />
        </div>

        <div data-tip={t("dialogs.riverEditor.riverLengthSelectedUnits")}>
          <div className="label">{t("dialogs.riverEditor.length")}</div>
          <input id="riverLength" disabled value={lengthUI} />
        </div>

        <div data-tip={t("dialogs.riverEditor.riverMouthWidthSelected")}>
          <div className="label">{t("dialogs.riverEditor.mouthWidth")}</div>
          <input id="riverWidth" disabled value={widthUI} />
        </div>

        <div data-tip={t("dialogs.riverEditor.riverSourceAdditionalWidth")}>
          <div className="label">{t("dialogs.riverEditor.sourceWidth")}</div>
          <input
            id="riverSourceWidth"
            type="number"
            min="0"
            max="3"
            step=".01"
            value={sourceWidth}
            onChange={e => riverEditorActions.changeSourceWidth(Number(e.target.value))}
          />
        </div>

        <div data-tip={t("dialogs.riverEditor.sourceElevationAboveSea")}>
          <div className="label">{t("dialogs.riverEditor.sourceElevation")}</div>
          <input
            id="riverSourceElevation"
            type="number"
            min="0"
            step="1"
            value={sourceElevation}
            onChange={e => riverEditorActions.changeSourceElevation(Number(e.target.value))}
          />
          <span className="input-unit">m</span>
        </div>

        <div data-tip={t("dialogs.riverEditor.waterTemperatureUppermostRiver")}>
          <div className="label">{t("dialogs.riverEditor.sourceWaterTemperature")}</div>
          <input
            id="riverSourceWaterTemperature"
            type="number"
            min="-50"
            max="60"
            step=".1"
            value={sourceWaterTemperature}
            onChange={e => riverEditorActions.changeSourceWaterTemperature(Number(e.target.value))}
          />
          <span className="input-unit">°C</span>
        </div>

        <div data-tip={t("dialogs.riverEditor.riverWidthMultiplierDefault")}>
          <div className="label">{t("dialogs.riverEditor.widthModifier")}</div>
          <input
            id="riverWidthFactor"
            type="number"
            min=".1"
            max="4"
            step=".1"
            value={widthFactor}
            onChange={e => riverEditorActions.changeWidthFactor(Number(e.target.value))}
          />
        </div>
      </div>
      <div id="riverFooter">
        <button
          id="riverCreateSelectingCells"
          data-tip={t("dialogs.riverEditor.createNewRiverSelecting")}
          className="icon-map-pin"
          type="button"
          onClick={riverEditorActions.createRiver}
        ></button>
        <button
          type="button"
          id="riverEditStyle"
          data-tip={t("dialogs.riverEditor.editStyleAllRivers")}
          className="icon-brush"
          onClick={riverEditorActions.editStyle}
        ></button>
        <button
          id="riverElevationProfile"
          data-tip={t("dialogs.riverEditor.showElevationProfileRiver")}
          className="icon-chart-area"
          type="button"
          onClick={riverEditorActions.showRiverElevationProfile}
        ></button>
        <button
          type="button"
          id="riverLegend"
          data-tip={t("dialogs.riverEditor.editFreeTextNotes")}
          className="icon-edit"
          onClick={riverEditorActions.editRiverLegend}
        ></button>
        <button
          id="riverRemove"
          data-tip={t("dialogs.riverEditor.removeRiver")}
          data-shortcut="Delete"
          className="icon-trash fastDelete"
          type="button"
          onClick={riverEditorActions.removeRiver}
        ></button>
      </div>
    </Dialog>
  );
};
