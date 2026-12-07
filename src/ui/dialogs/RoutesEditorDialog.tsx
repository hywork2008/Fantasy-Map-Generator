import type React from "react";
import { useTranslation } from "react-i18next";
import { routesEditorActions } from "@/controllers/routes-editor";
import { getRouteGroupLabel } from "@/i18n/generatedNames";
import { useRoutesEditorState } from "@/store/routesEditorState";
import { IconButton } from "@/ui/components/IconButton";
import { Dialog } from "./Dialog";

export const RoutesEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const {
    isOpen,
    isCreatorOpen,
    routeId,
    routeName,
    routeGroup,
    routeLength,
    isWaterRoute,
    isLocked,
    isSplitMode,
    allGroups,
    creatorGroup,
    creatorPoints
  } = useRoutesEditorState();

  if (isOpen) {
    return (
      <Dialog isOpen={isOpen} title={t("dialogs.titles.editRoute")} onClose={routesEditorActions.closeRouteEditor}>
        <div id="routeEditor" className="editor-body">
          <div className="editor-row">
            <span>ID:</span>
            <span id="routeId">{routeId.replace(/^route/, "")}</span>
          </div>
          <div className="editor-row">
            <label htmlFor="routeName">{t("dialogs.routesEditor.name")}</label>
            <input
              id="routeName"
              type="text"
              value={routeName}
              onChange={e => routesEditorActions.changeName(e.target.value)}
            />
            <button
              type="button"
              id="routeGenerateName"
              className="icon-arrows-cw"
              data-tip={t("dialogs.routesEditor.clickGenerateNewName")}
              onClick={routesEditorActions.generateName}
            />
          </div>

          <div className="editor-row">
            <label htmlFor="routeGroup">{t("dialogs.routesEditor.group")}</label>
            <select id="routeGroup" value={routeGroup} onChange={e => routesEditorActions.changeGroup(e.target.value)}>
              {allGroups.map(group => (
                <option key={group} value={group}>
                  {getRouteGroupLabel(group)}
                </option>
              ))}
            </select>
            <button
              type="button"
              id="routeGroupEdit"
              className="icon-pencil"
              data-tip={t("dialogs.routesEditor.clickEditRouteGroups")}
              onClick={routesEditorActions.editRouteGroups}
            />
            <button
              type="button"
              id="routeEditStyle"
              className="icon-brush"
              data-tip={t("dialogs.routesEditor.clickEditGroupStyle")}
              onClick={routesEditorActions.editRouteGroupStyle}
            />
          </div>

          <div className="editor-row">
            <label htmlFor="routeLength">{t("dialogs.routesEditor.length")}</label>
            <span id="routeLength">{routeLength}</span>
          </div>

          <div className="editor-row d-flex">
            <button
              type="button"
              id="routeCreateSelectingCells"
              className="icon-plus"
              data-tip={t("dialogs.routesEditor.createNewRouteClicking")}
              onClick={routesEditorActions.showCreationDialog}
            >
              {t("dialogs.routesEditor.newRoute")}
            </button>
            <button
              type="button"
              id="routeSplit"
              className={`icon-scissors${isSplitMode ? " pressed" : ""}`}
              data-tip={t("dialogs.routesEditor.clickActivateSplitMode")}
              onClick={routesEditorActions.toggleSplitMode}
            >
              {t("dialogs.routesEditor.split")}
            </button>
            <button
              type="button"
              id="routeJoin"
              className="icon-link"
              data-tip={t("dialogs.routesEditor.joinAnotherRoute")}
              onClick={routesEditorActions.openJoinRoutesDialog}
            >
              {t("dialogs.routesEditor.join")}
            </button>
            <button
              type="button"
              id="routeElevationProfile"
              className="icon-level-up"
              data-tip={t("dialogs.routesEditor.showRouteElevationProfile")}
              onClick={routesEditorActions.showRouteElevationProfile}
              style={{ display: isWaterRoute ? "none" : "inline-block" }}
            >
              {t("dialogs.routesEditor.elevation")}
            </button>
            <button
              type="button"
              id="routeLegend"
              className="icon-list-bullet"
              data-tip={t("dialogs.routesEditor.editRouteLegend")}
              onClick={routesEditorActions.editRouteLegend}
            >
              {t("dialogs.routesEditor.legend")}
            </button>
            <button
              type="button"
              id="routeLock"
              className={isLocked ? "icon-lock" : "icon-lock-open"}
              data-tip={t("dialogs.routesEditor.lockUnlockRoute")}
              onClick={routesEditorActions.toggleLockButton}
            >
              {t("dialogs.routesEditor.lock")}
            </button>
            <button
              type="button"
              id="routeRemove"
              className="icon-trash-empty"
              data-tip={t("dialogs.routesEditor.removeRoute")}
              onClick={routesEditorActions.removeRoute}
            >
              {t("common.remove")}
            </button>
          </div>
        </div>
      </Dialog>
    );
  }

  if (isCreatorOpen) {
    return (
      <Dialog
        isOpen={isCreatorOpen}
        title={t("dialogs.titles.createRoute")}
        onClose={routesEditorActions.closeRouteCreator}
      >
        <div id="routeCreator" className="editor-body">
          <div className="editor-row">
            <label htmlFor="routeCreatorGroupSelect">{t("dialogs.routesEditor.group")}</label>
            <select
              id="routeCreatorGroupSelect"
              value={creatorGroup}
              onChange={e => routesEditorActions.changeCreatorGroup(e.target.value)}
            >
              {allGroups.map(group => (
                <option key={group} value={group}>
                  {getRouteGroupLabel(group)}
                </option>
              ))}
            </select>
            <button
              type="button"
              id="routeCreatorGroupEdit"
              className="icon-pencil"
              data-tip={t("dialogs.routesEditor.clickEditRouteGroups")}
              onClick={routesEditorActions.editRouteGroups}
            />
          </div>

          <div id="routeCreatorBody">
            {creatorPoints.map(pt => {
              const ptStr = `${pt.x}-${pt.y}-${pt.cellId}`;
              return (
                <div key={ptStr} className="d-grid">
                  <span>
                    <b>{t("dialogs.routesEditor.cell")}</b>: {pt.cellId}
                  </span>
                  <span>
                    <b>X</b>: {pt.x}
                  </span>
                  <span>
                    <b>Y</b>: {pt.y}
                  </span>
                  <IconButton
                    data-tip={t("dialogs.routesEditor.removePoint")}
                    className="icon-trash-empty pointer"
                    onClick={() => routesEditorActions.removeCreatorPoint(ptStr)}
                  />
                </div>
              );
            })}
          </div>

          <div className="editor-row d-flex">
            <button type="button" id="routeCreatorCancel" onClick={routesEditorActions.closeRouteCreator}>
              {t("common.cancel")}
            </button>
            <button
              type="button"
              id="routeCreatorComplete"
              className="primary"
              onClick={routesEditorActions.completeCreation}
            >
              {t("dialogs.routesEditor.complete")}
            </button>
          </div>
        </div>
      </Dialog>
    );
  }

  return null;
};
