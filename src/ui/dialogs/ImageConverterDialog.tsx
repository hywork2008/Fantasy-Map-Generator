import type React from "react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { HeightmapEditorActions } from "@/controllers/heightmapEditor";
import { useDialogState } from "@/store/dialogState";
import { setHeightmapEditorState, useHeightmapEditorState } from "@/store/heightmapEditorState";
import { IconButton } from "@/ui/components/IconButton";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const ImageConverterDialog: React.FC = () => {
  const isOpen = useDialogState(state => state.openDialogs.has("imageConverter"));
  const {
    imageConverterOverlay,
    imageConverterUnassigned,
    imageConverterAssigned,
    imageConverterSelectedColor,
    imageConverterHoveredHeight
  } = useHeightmapEditorState();

  const imageInputRef = useRef<HTMLInputElement>(null);
  const { t } = useTranslation();

  const handleColorClick = (color: string) => {
    HeightmapEditorActions.imageConverterSelectColor?.(color);
  };

  const handlePaletteHover = (height: number) => {
    setHeightmapEditorState({ imageConverterHoveredHeight: height });
  };

  const handlePaletteLeave = () => {
    setHeightmapEditorState({ imageConverterHoveredHeight: null });
  };

  const handlePaletteClick = (height: number) => {
    if (imageConverterSelectedColor) {
      HeightmapEditorActions.imageConverterAssignHeight?.(height);
    }
  };

  // Pre-generate palette colors 0 to 100 for display
  const palette = Array.from({ length: 101 }, (_, i) => i);

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.imageConverter.title")} onClose={() => closeDialog("imageConverter")}>
      <div id="imageConverterContainer">
        <div>
          <div id="convertImageButtons">
            <input
              ref={imageInputRef}
              type="file"
              id="imageConverterFileInput"
              className="d-none"
              accept="image/*"
              onChange={e => HeightmapEditorActions.imageConverterUploadImage?.(e.target as HTMLInputElement)}
            />
            <button
              type="button"
              id="convertImageLoad"
              data-tip={t("dialogs.imageConverter.load")}
              className="icon-upload"
              onClick={() => imageInputRef.current?.click()}
            />
            <button
              type="button"
              id="convertAutoLum"
              data-tip={t("dialogs.imageConverter.autoLum")}
              className="icon-adjust"
              onClick={() => HeightmapEditorActions.imageConverterAutoAssign?.("lum")}
            />
            <button
              type="button"
              id="convertAutoHue"
              data-tip={t("dialogs.imageConverter.autoHue")}
              className="icon-paint-roller"
              onClick={() => HeightmapEditorActions.imageConverterAutoAssign?.("hue")}
            />
            <button
              type="button"
              id="convertAutoFMG"
              data-tip={t("dialogs.imageConverter.autoScheme")}
              className="icon-layer-group"
              onClick={() => HeightmapEditorActions.imageConverterAutoAssign?.("scheme")}
            />
            <button
              type="button"
              id="convertColorsButton"
              data-tip={t("dialogs.imageConverter.colors")}
              className="icon-signal"
              onClick={HeightmapEditorActions.imageConverterSetColorsNumber}
            />
            <button
              type="button"
              id="convertCancel"
              data-tip={t("dialogs.imageConverter.cancel")}
              className="icon-cancel"
              onClick={HeightmapEditorActions.imageConverterCancel}
            />
          </div>
          <div data-tip={t("dialogs.imageConverter.opacityTip")}>
            <i>{t("dialogs.imageConverter.opacity")}</i>
            <br />
            <input
              id="convertOverlay"
              type="range"
              min={0}
              max={1}
              step=".01"
              value={imageConverterOverlay}
              onChange={e => HeightmapEditorActions.imageConverterSetOverlayOpacity?.(+e.target.value)}
            />
            <input
              id="convertOverlayNumber"
              type="number"
              min={0}
              max={1}
              step=".01"
              value={imageConverterOverlay}
              onChange={e => HeightmapEditorActions.imageConverterSetOverlayOpacity?.(+e.target.value)}
            />
          </div>

          <div
            data-tip={t("dialogs.imageConverter.setHeightTip")}
            id="colorsSelect"
            style={{
              display: imageConverterUnassigned.length || Object.keys(imageConverterAssigned).length ? "block" : "none"
            }}
          >
            <i>{t("dialogs.imageConverter.setHeight")} </i>
            <span id="colorsSelectValue">{imageConverterHoveredHeight !== null ? imageConverterHoveredHeight : 0}</span>
            <span>
              (
              <span id="colorsSelectFriendly">
                {imageConverterHoveredHeight !== null ? imageConverterHoveredHeight : 0}
              </span>
              )
            </span>
            <br />
            <div id="imageConverterPalette">
              {palette.map(h => (
                <IconButton
                  key={h}
                  data-color={h}
                  className={`color-div ${imageConverterHoveredHeight === h ? "hoveredColor" : ""}`}
                  style={{ backgroundColor: `hsl(${h}, 50%, 50%)` /* Approximation for visual */ }}
                  onMouseEnter={() => handlePaletteHover(h)}
                  onMouseLeave={handlePaletteLeave}
                  onClick={() => handlePaletteClick(h)}
                />
              ))}
            </div>
          </div>

          <div
            data-tip={t("dialogs.imageConverter.assignedTip")}
            id="colorsAssigned"
            style={{ display: Object.keys(imageConverterAssigned).length ? "block" : "none" }}
          >
            <i>{t("dialogs.imageConverter.assigned", { count: Object.keys(imageConverterAssigned).length })}</i>
            <div id="colorsAssignedContainer" className="colorsContainer">
              {Object.entries(imageConverterAssigned)
                .sort(([, hA], [, hB]) => hA - hB)
                .map(([color, height]) => (
                  <IconButton
                    key={color}
                    data-color={color}
                    data-height={height}
                    className={`color-div ${imageConverterSelectedColor === color ? "selectedColor" : ""}`}
                    style={{ backgroundColor: color }}
                    onClick={() => handleColorClick(color)}
                  />
                ))}
            </div>
          </div>

          <div
            data-tip={t("dialogs.imageConverter.unassignedTip")}
            id="colorsUnassigned"
            style={{ display: imageConverterUnassigned.length ? "block" : "none" }}
          >
            <i>{t("dialogs.imageConverter.unassigned", { count: imageConverterUnassigned.length })}</i>
            <div id="colorsUnassignedContainer" className="colorsContainer">
              {imageConverterUnassigned.map(color => (
                <IconButton
                  key={color}
                  data-color={color}
                  className={`color-div ${imageConverterSelectedColor === color ? "selectedColor" : ""}`}
                  style={{ backgroundColor: color }}
                  onClick={() => handleColorClick(color)}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            id="convertComplete"
            data-tip={t("dialogs.imageConverter.completeTip")}
            className="glow"
            onClick={HeightmapEditorActions.imageConverterApply}
          >
            {t("dialogs.imageConverter.complete")}
          </button>
        </div>
      </div>
    </Dialog>
  );
};
