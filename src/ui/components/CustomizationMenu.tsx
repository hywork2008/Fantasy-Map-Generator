import type React from "react";
import { useTranslation } from "react-i18next";
import { HeightmapEditorActions } from "@/controllers/heightmapEditor";
import { useGenerationRequest } from "@/store/generationRequestState";
import { setHeightmapEditorState, useHeightmapEditorState } from "@/store/heightmapEditorState";
import { useViewModeState } from "@/store/viewModeState";
import { useViewState } from "@/store/viewState";
import { SliderInput } from "./SliderInput";
export const CustomizationMenu: React.FC = () => {
  const { t } = useTranslation();
  const { isCustomizationMode, activeMenu } = useViewState();
  const options = useGenerationRequest();
  const editor = useHeightmapEditorState();
  const { activeViewMode } = useViewModeState();
  const isVisible = isCustomizationMode && activeMenu === "toolsTab";

  return (
    <div id="customizationMenu" className="tabcontent" style={{ display: isVisible ? "block" : "none" }}>
      <p>{t("components.customizationMenu.heightmapCustomizationTools")}</p>
      <div id="customizeTools">
        <button
          type="button"
          data-tip={t("components.customizationMenu.displayBrushesPanel")}
          id="paintBrushes"
          onClick={() => HeightmapEditorActions.openBrushesPanel()}
        >
          {t("components.customizationMenu.paintBrushes")}
        </button>
        <button
          type="button"
          data-tip={t("components.customizationMenu.openTemplateEditor")}
          id="applyTemplate"
          className="d-none"
          onClick={() => HeightmapEditorActions.openTemplateEditor()}
        >
          {t("components.customizationMenu.templateEditor")}
        </button>
        <button
          type="button"
          data-tip={t("components.customizationMenu.openImageConverter")}
          id="convertImage"
          className="d-none"
          onClick={() => HeightmapEditorActions.openImageConverter()}
        >
          {t("components.customizationMenu.imageConverter")}
        </button>
        <button
          type="button"
          data-tip={t("components.customizationMenu.renderHeightmapDataSmall")}
          id="heightmapPreview"
          onClick={() => HeightmapEditorActions.toggleHeightmapPreview()}
        >
          {t("components.customizationMenu.preview")}
        </button>
        <button
          type="button"
          data-tip={t("components.customizationMenu.previewHeightmap3dScene")}
          id="heightmap3DView"
          className={activeViewMode === "heightmap3DView" ? "pressed" : ""}
          onClick={e => HeightmapEditorActions.changeViewMode(e)}
        >
          {t("components.customizationMenu.n3dScene")}
        </button>
      </div>

      <p>{t("components.customizationMenu.options")}</p>
      <div id="customizeOptions">
        <div data-tip={t("components.customizationMenu.heightmapEditMode")}>
          {t("components.customizationMenu.editMode")} <span id="heightmapEditMode"></span>
        </div>
        <div data-tip={t("components.customizationMenu.renderCellsBelowSea")}>
          <input
            id="renderOcean"
            className="checkbox"
            type="checkbox"
            checked={editor.renderOcean}
            onChange={e => {
              setHeightmapEditorState({ renderOcean: e.target.checked });
              HeightmapEditorActions.mockHeightmap();
            }}
          />
          <label htmlFor="renderOcean" className="checkbox-label">
            {t("components.customizationMenu.renderOceanCells")}
          </label>
        </div>
        <div id="allowErosionBox" data-tip={t("components.customizationMenu.regenerateRiversAllowWater")}>
          <input
            id="allowErosion"
            className="checkbox"
            type="checkbox"
            checked={editor.allowErosion}
            onChange={e => setHeightmapEditorState({ allowErosion: e.target.checked })}
          />
          <label htmlFor="allowErosion" className="checkbox-label">
            {t("components.customizationMenu.allowWaterErosion")}
          </label>
        </div>
        <div data-tip={t("components.customizationMenu.maximumNumberIterationsTaken")}>
          <SliderInput
            id="resolveDepressionsStepsInput"
            data-stored="resolveDepressionsSteps"
            min={0}
            max={500}
            value={options.resolveDepressionsSteps}
            onChange={val => options.setRequest("resolveDepressionsSteps", Number(val))}
          >
            <div>{t("components.customizationMenu.depressionsFillingMaxIterations")}</div>
          </SliderInput>
        </div>
        <div data-tip={t("components.customizationMenu.depressionDepthFormNew")}>
          <SliderInput
            id="lakeElevationLimitInput"
            data-stored="lakeElevationLimit"
            min={0}
            max={80}
            value={options.lakeElevationLimit}
            onChange={val => options.setRequest("lakeElevationLimit", Number(val))}
          >
            <div>{t("components.customizationMenu.depressionDepthThreshold")}</div>
          </SliderInput>
        </div>
      </div>

      <p>{t("components.customizationMenu.statistics")}</p>
      <div>
        <span>{t("components.customizationMenu.landCells")} </span>
        <span id="landmassCounter">0</span>
        <span>{t("components.customizationMenu.meanHeight")} </span>
        <span id="landmassAverage">0</span>
      </div>

      <p>{t("components.customizationMenu.cellInfo")}</p>
      <div>
        <span>{t("components.customizationMenu.coord")} </span>
        <span id="heightmapInfoX"></span>/<span id="heightmapInfoY"></span>
        <br />
        <span>{t("components.customizationMenu.cell")} </span>
        <span id="heightmapInfoCell"></span>
        <br />
        <span>{t("components.customizationMenu.height")} </span>
        <span id="heightmapInfoHeight"></span>
      </div>
    </div>
  );
};
