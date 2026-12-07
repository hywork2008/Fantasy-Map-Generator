import type React from "react";
import { useTranslation } from "react-i18next";
import { lakeEditorActions } from "@/controllers/lakes-editor";
import { useDialogState } from "@/store/dialogState";
import { useLakeEditorState } from "@/store/lakeEditorState";
import { IconButton } from "@/ui/components/IconButton";
import { getAreaUnit } from "@/ui/helpers/domUtils";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const LakeEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("lakeEditor"));
  const lakeData = useLakeEditorState(state => state.lakeData);
  const groups = useLakeEditorState(state => state.groups);
  const isNewGroupInputOpen = useLakeEditorState(state => state.isNewGroupInputOpen);
  const setIsNewGroupInputOpen = useLakeEditorState(state => state.setIsNewGroupInputOpen);

  if (!isOpen || !lakeData) return null;

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.editLake")} onClose={() => closeDialog("lakeEditor")}>
      <div id="lakeBody">
        <div>
          <div className="label">ID:</div>
          <span id="lakeId">{lakeData.id}</span>
        </div>
        <div>
          <div className="label">{t("dialogs.lakeEditor.name")}</div>
          <IconButton
            data-tip={t("dialogs.lakeEditor.generateCultureSpecificName")}
            className="icon-book pointer"
            onClick={() => lakeEditorActions.generateNameCulture()}
          ></IconButton>
          <IconButton
            data-tip={t("dialogs.lakeEditor.generateRandomNameLake")}
            className="icon-globe pointer"
            onClick={() => lakeEditorActions.generateNameRandom()}
          ></IconButton>
          <input
            data-tip={t("dialogs.lakeEditor.typeRenameLake")}
            autoCorrect="off"
            spellCheck="false"
            value={lakeData.name}
            onChange={e => lakeEditorActions.changeName(e.target.value)}
          />
          <span data-tip={t("dialogs.lakeEditor.speakNameChangeVoice")} className="speaker">
            🔊
          </span>
        </div>

        <div data-tip={t("dialogs.lakeEditor.typeChangeLakeType")}>
          <div className="label">{t("dialogs.lakeEditor.type")}</div>
          <IconButton
            data-tip={t("dialogs.lakeEditor.removeGroup")}
            className="icon-trash-empty pointer"
            onClick={() => lakeEditorActions.removeLakeGroup()}
          ></IconButton>
          <IconButton
            data-tip={t("dialogs.lakeEditor.createNewTypeGroup")}
            className="icon-plus pointer"
            onClick={() => setIsNewGroupInputOpen(!isNewGroupInputOpen)}
          ></IconButton>

          {isNewGroupInputOpen ? (
            <input
              placeholder={t("dialogs.lakeEditor.typeName")}
              data-tip={t("dialogs.lakeEditor.provideNameNewGroup")}
              autoFocus
              onBlur={() => setIsNewGroupInputOpen(false)}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  lakeEditorActions.createNewGroup(e.currentTarget.value);
                  setIsNewGroupInputOpen(false);
                } else if (e.key === "Escape") {
                  setIsNewGroupInputOpen(false);
                }
              }}
            />
          ) : (
            <select
              data-tip={t("dialogs.lakeEditor.selectLakeTypeGroup")}
              value={lakeData.group}
              onChange={e => lakeEditorActions.changeLakeGroup(e.target.value)}
            >
              {groups.map(g => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}

          <IconButton
            data-tip={t("dialogs.lakeEditor.editLakeGroupStyle")}
            className="icon-brush pointer"
            onClick={() => lakeEditorActions.editGroupStyle()}
          ></IconButton>
        </div>

        <div data-tip={t("dialogs.lakeEditor.lakeAreaSelectedUnits")}>
          <div className="label">{t("dialogs.lakeEditor.area")}</div>
          <input disabled value={`${Math.round(lakeData.area).toLocaleString()} ${getAreaUnit()}`} />
        </div>

        <div data-tip={t("dialogs.lakeEditor.lakeShoreLengthSelected")}>
          <div className="label">{t("dialogs.lakeEditor.shoreLength")}</div>
          <input disabled value={`${Math.round(lakeData.shoreLength).toLocaleString()} km`} />
        </div>

        <div data-tip={t("dialogs.lakeEditor.lakeElevationSelectedUnits")}>
          <div className="label">{t("dialogs.lakeEditor.elevation")}</div>
          <input disabled value={`${lakeData.elevation} ft`} />
        </div>

        <div data-tip={t("dialogs.lakeEditor.lakeAverageDepthSelected")}>
          <div className="label">{t("dialogs.lakeEditor.averageDepth")}</div>
          <input disabled value={`${lakeData.averageDepth} ft`} />
        </div>

        <div data-tip={t("dialogs.lakeEditor.lakeMaximumDepthSelected")}>
          <div className="label">{t("dialogs.lakeEditor.maxDepth")}</div>
          <input disabled value={`${lakeData.maxDepth} ft`} />
        </div>

        <div data-tip={t("dialogs.lakeEditor.lakeWaterSupplyIf")}>
          <div className="label">{t("dialogs.lakeEditor.supply")}</div>
          <input disabled value={lakeData.flux} />
        </div>

        <div data-tip={t("dialogs.lakeEditor.evaporationLakeSurfaceIf")}>
          <div className="label">{t("dialogs.lakeEditor.evaporation")}</div>
          <input disabled value={lakeData.evaporation} />
        </div>

        <div data-tip={t("dialogs.lakeEditor.numberLakeInletRivers")}>
          <div className="label">{t("dialogs.lakeEditor.inlets")}</div>
          <input disabled value={lakeData.inlets.length || "no"} title={lakeData.inlets.join(", ")} />
        </div>

        <div data-tip={t("dialogs.lakeEditor.lakeOutletRiver")}>
          <div className="label">{t("dialogs.lakeEditor.outlet")}</div>
          <input disabled value={lakeData.outlet ?? "no"} />
        </div>
      </div>
      <div id="lakeFooter">
        <button
          type="button"
          data-tip={t("dialogs.lakeEditor.editFreeTextNotes")}
          className="icon-edit"
          onClick={() => lakeEditorActions.editLakeLegend()}
        ></button>
      </div>
    </Dialog>
  );
};
