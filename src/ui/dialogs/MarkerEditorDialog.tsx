import type React from "react";
import { useTranslation } from "react-i18next";
import { closeMarkerEditor, markersEditorActions } from "@/controllers/markers-editor";
import { showElementLockTip } from "@/services/tooltipService";
import { useMarkersEditorState } from "@/store/markersEditorState";
import { Dialog } from "./Dialog";

export const MarkerEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const {
    isOpen,
    selectedId,
    type,
    icon,
    iconSize,
    iconShiftX,
    iconShiftY,
    size,
    pin,
    fill,
    stroke,
    isLocked,
    isAdding
  } = useMarkersEditorState();

  if (!isOpen) return null;

  const isExternal = icon.startsWith("http") || icon.startsWith("data:image");

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.markerEditor")} onClose={closeMarkerEditor}>
      <div id="markerBody">
        <div>
          <div className="label">ID:</div>
          <span id="markerId">{selectedId}</span>
        </div>
        <div data-tip={t("dialogs.markerEditor.markerTypeStyleChanges")}>
          <div className="label">{t("dialogs.markerEditor.type")}</div>
          <input id="markerType" value={type} onChange={e => markersEditorActions.changeMarkerType(e.target.value)} />
        </div>

        <div data-tip={t("dialogs.markerEditor.markerIcon")} className="d-flex">
          <div className="label">{t("dialogs.markerEditor.icon")}</div>
          <div id="markerIcon">
            {isExternal ? <img src={icon} alt={t("dialogs.markerEditor.markerIcon2")} /> : icon}
          </div>
          <button type="button" id="markerIconSelect" onClick={markersEditorActions.changeMarkerIcon}>
            {t("dialogs.markerEditor.select")}
          </button>
        </div>

        <div data-tip={t("dialogs.markerEditor.markerMarkerElementIcon")}>
          <div className="label">{t("dialogs.markerEditor.size")}</div>
          <input
            data-tip={t("dialogs.markerEditor.markerElementSizePixels")}
            id="markerSize"
            type="number"
            min="2"
            max="500"
            value={size}
            onChange={e => markersEditorActions.changeMarkerSize(Number(e.target.value))}
          />
          <input
            data-tip={t("dialogs.markerEditor.markerIconSizesPixels")}
            id="markerIconSize"
            type="number"
            min="2"
            max="20"
            step="0.5"
            value={iconSize}
            onChange={e => markersEditorActions.changeIconSize(Number(e.target.value))}
          />
        </div>

        <div data-tip={t("dialogs.markerEditor.markerIconShiftX")}>
          <div className="label">{t("dialogs.markerEditor.iconShift")}</div>
          <input
            id="markerIconShiftX"
            type="number"
            min="0"
            max="100"
            step="1"
            value={iconShiftX}
            onChange={e => markersEditorActions.changeIconShiftX(Number(e.target.value))}
          />
          <input
            id="markerIconShiftY"
            type="number"
            min="0"
            max="100"
            step="1"
            value={iconShiftY}
            onChange={e => markersEditorActions.changeIconShiftY(Number(e.target.value))}
          />
        </div>

        <div data-tip={t("dialogs.markerEditor.markerPinShape")}>
          <div className="label">{t("dialogs.markerEditor.pinShape")}</div>
          <select id="markerPin" value={pin} onChange={e => markersEditorActions.changeMarkerPin(e.target.value)}>
            <option value="bubble">{t("dialogs.markerEditor.bubble")}</option>
            <option value="pin">{t("dialogs.markerEditor.pin")}</option>
            <option value="square">{t("dialogs.markerEditor.square")}</option>
            <option value="squarish">{t("dialogs.markerEditor.squarish")}</option>
            <option value="diamond">{t("dialogs.markerEditor.diamond")}</option>
            <option value="hex">{t("dialogs.markerEditor.hex")}</option>
            <option value="hexy">{t("dialogs.markerEditor.hexy")}</option>
            <option value="shieldy">{t("dialogs.markerEditor.shieldy")}</option>
            <option value="shield">{t("dialogs.markerEditor.shield")}</option>
            <option value="pentagon">{t("dialogs.markerEditor.pentagon")}</option>
            <option value="heptagon">{t("dialogs.markerEditor.heptagon")}</option>
            <option value="circle">{t("dialogs.markerEditor.circle")}</option>
            <option value="no">No</option>
          </select>
        </div>

        <div data-tip={t("dialogs.markerEditor.pinFillStrokeColors")}>
          <div className="label">{t("dialogs.markerEditor.pinColors")}</div>
          <input
            id="markerFill"
            type="color"
            value={fill}
            onChange={e => markersEditorActions.changePinFill(e.target.value)}
          />
          <input
            id="markerStroke"
            type="color"
            value={stroke}
            onChange={e => markersEditorActions.changePinStroke(e.target.value)}
          />
        </div>
      </div>

      <div id="markerFooter">
        <button
          type="button"
          id="markerNotes"
          data-tip={t("dialogs.markerEditor.editPlaceLegendNotes")}
          className="icon-edit"
          onClick={markersEditorActions.editMarkerLegend}
        ></button>
        <button
          type="button"
          id="markerLock"
          className={isLocked ? "icon-lock" : "icon-lock-open"}
          onMouseOver={e => showElementLockTip(e.nativeEvent)}
          onClick={markersEditorActions.toggleMarkerLock}
        ></button>
        <button
          type="button"
          id="markerAdd"
          data-tip={t("dialogs.markerEditor.addAdditionalMarkerType")}
          className={`icon-plus ${isAdding ? "pressed" : ""}`}
          onClick={markersEditorActions.toggleAddMarker}
        ></button>
        <button
          id="markerRemove"
          data-tip={t("dialogs.markerEditor.removeMarker")}
          data-shortcut="Delete"
          className="icon-trash fastDelete"
          type="button"
          onClick={markersEditorActions.confirmMarkerDeletion}
        ></button>
      </div>
    </Dialog>
  );
};
