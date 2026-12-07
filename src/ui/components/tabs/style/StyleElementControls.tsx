import { useTranslation } from "react-i18next";
import {
  applyBurgIconsIcon,
  applyBurgIconsLinejoin,
  applyClipping,
  applyCoastlineAuto,
  applyCompassShiftX,
  applyCompassShiftY,
  applyFillColor,
  applyFontShiftX,
  applyFontShiftY,
  applyFontSize,
  applyFontSizeMinus,
  applyFontSizePlus,
  applyGridScale,
  applyGridShiftX,
  applyGridShiftY,
  applyGridType,
  applyHeightmapCurve,
  applyHeightmapRenderOcean,
  applyHeightmapScheme,
  applyLabelsHideGroup,
  applyLegendBack,
  applyOceanFill,
  applyOceanPattern,
  applyOutlineLayers,
  applyPopulationRuralStroke,
  applyPopulationUrbanStroke,
  applyReliefSet,
  applyRescaleMarkers,
  applyScaleBarInput,
  applyShadow,
  applySliderChange,
  applyStatesBodyFilter,
  applyStrokeColor,
  applyStrokeDasharray,
  applyStrokeLinecap,
  applyStyleFilter,
  applyTemperatureFill,
  applyTextureSelect,
  applyTextureShiftX,
  applyTextureShiftY,
  applyVignetteHeight,
  applyVignettePreset,
  applyVignetteRx,
  applyVignetteRy,
  applyVignetteWidth,
  applyVignetteX,
  applyVignetteY,
  changeFont,
  openHeightmapSchemeDialog,
  selectStyleElement,
  textureProvideURL,
  VIGNETTE_PRESETS
} from "@/controllers/style";
import { invokeActiveZooming } from "@/main";
import { fonts } from "@/services/fonts";
import { useAppPreferences } from "@/store/appPreferencesState";
import { useExtensionState } from "@/store/extensionState";
import { useStyleState } from "@/store/styleState";
import { SliderInput } from "@/ui/components/SliderInput";
import { openDialog } from "@/ui/dialogs/dialogService";

export function StyleElementControls() {
  const { t } = useTranslation();
  const visibility = useStyleState(state => state.visibility);
  const values = useStyleState(state => state.values);
  const options = useStyleState(state => state.options);
  const activeGroup = useStyleState(state => state.activeGroup);

  const hideLabels = useAppPreferences(state => state.hideLabels);
  const rescaleLabels = useAppPreferences(state => state.rescaleLabels);
  const setPreference = useAppPreferences(state => state.setPreference);

  const styleConfigs = useExtensionState(state => state.styleConfigs);
  const enabledExtensions = useExtensionState(state => state.enabledExtensions);
  const extensionConfigs = styleConfigs.filter(c => enabledExtensions[c.extensionId]);

  const str = (key: string, fallback = "") => String(values[key] ?? fallback);
  const num = (key: string, fallback = "0") => String(values[key] ?? fallback);
  const bool = (key: string) => values[key] === "1" || values[key] === 1;

  const slider = (id: string, min: string, max: string, step: string) => (
    <SliderInput
      id={id}
      min={min}
      max={max}
      step={step}
      value={values[id] ?? ""}
      onChange={v => applySliderChange(id, v)}
    />
  );

  const filterOptions = options.styleFilterInput ?? [];
  const scaleBarFilterOptions = options.styleScaleBarBackgroundFilter ?? [];
  const statesBodyFilterOptions = options.styleStatesBodyFilter ?? [];
  const heightmapSchemeOptions = options.styleHeightmapScheme ?? [];
  const groupOptions = options.styleGroupSelect ?? [];
  const textureCustomOptions = options.styleTextureCustom ?? [];

  return (
    <table id="styleElements">
      <caption id="styleIsOff" data-tip={t("styleTab.controls.theSelectedLayerNot")}>
        {t("styleTab.controls.ensureElementVisibilityToggled")}
      </caption>

      <tbody id="styleGroup" style={{ display: visibility.styleGroup ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectElementGroup")}>
          <td>
            <b>{t("styleTab.controls.group")}</b>
          </td>
          <td>
            <select
              id="styleGroupSelect"
              value={activeGroup}
              onChange={e => {
                useStyleState.getState().setActiveGroup(e.target.value);
                selectStyleElement();
              }}
            >
              {groupOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </td>
        </tr>
      </tbody>

      <tbody id="styleHeightmap" style={{ display: visibility.styleHeightmap ? "block" : "none" }}>
        <tr
          id="styleHeightmapRenderOceanOption"
          data-tip={t("styleTab.controls.checkRenderOceanHeights")}
          style={{ display: str("styleHeightmapRenderOceanOptionVisible") === "1" ? "block" : "none" }}
        >
          <td colSpan={2}>
            <input
              id="styleHeightmapRenderOcean"
              className="checkbox"
              type="checkbox"
              checked={bool("styleHeightmapRenderOcean")}
              onChange={e => applyHeightmapRenderOcean(e.target.checked)}
            />
            <label htmlFor="styleHeightmapRenderOcean" className="checkbox-label">
              {t("styleTab.controls.renderOceanHeights")}
            </label>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.terracingPowerSet0")}>
          <td>{t("styleTab.controls.terracing")}</td>
          <td>{slider("styleHeightmapTerracing", "0", "20", "1")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.layersReductionRateIncrease")}>
          <td>{t("styleTab.controls.reduceLayers")}</td>
          <td>{slider("styleHeightmapSkip", "0", "10", "1")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.lineSimplificationRateIncrease")}>
          <td>{t("styleTab.controls.simplifyLine")}</td>
          <td>{slider("styleHeightmapSimplification", "0", "10", "1")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.selectLineInterpolationType")}>
          <td>{t("styleTab.controls.lineStyle")}</td>
          <td>
            <select
              id="styleHeightmapCurve"
              value={str("styleHeightmapCurve")}
              onChange={e => applyHeightmapCurve(e.target.value)}
            >
              <option value="curveBasisClosed">{t("styleTab.controls.curved")}</option>
              <option value="curveLinear">{t("styleTab.controls.linear")}</option>
              <option value="curveStep">{t("styleTab.controls.rectangular")}</option>
            </select>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.selectColorSchemeElement")}>
          <td>{t("styleTab.controls.colorScheme")}</td>
          <td>
            <select
              id="styleHeightmapScheme"
              value={str("styleHeightmapScheme")}
              onChange={e => applyHeightmapScheme(e.target.value)}
            >
              {heightmapSchemeOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              id="openCreateHeightmapSchemeButton"
              data-tip={t("styleTab.controls.clickAddCustomHeightmap")}
              className="icon-plus sideButton"
              type="button"
              onClick={openHeightmapSchemeDialog}
            ></button>
          </td>
        </tr>
      </tbody>

      <tbody id="styleOpacity" style={{ display: visibility.styleOpacity ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setOpacity0Transparent")}>
          <td>{t("styleTab.controls.opacity")}</td>
          <td>{slider("styleOpacityInput", "0", "1", "0.01")}</td>
        </tr>
      </tbody>

      <tbody id="styleLegend" style={{ display: visibility.styleLegend ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setMaximumNumberItems")}>
          <td>{t("styleTab.controls.columnItems")}</td>
          <td>{slider("styleLegendColItems", "1", "30", "1")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setBackgroundColor")}>
          <td>{t("styleTab.controls.background")}</td>
          <td>
            <input
              id="styleLegendBack"
              type="color"
              value={str("styleLegendBack", "#ffffff")}
              onChange={e => applyLegendBack(e.target.value)}
            />
            <output id="styleLegendBackOutput">{str("styleLegendBack", "#ffffff")}</output>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setBackgroundOpacity")}>
          <td>{t("styleTab.controls.opacity")}</td>
          <td>{slider("styleLegendOpacity", "0", "1", ".01")}</td>
        </tr>
      </tbody>

      <tbody id="stylePopulation" style={{ display: visibility.stylePopulation ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setBarColorRural")}>
          <td>{t("styleTab.controls.ruralColor")}</td>
          <td>
            <input
              id="stylePopulationRuralStrokeInput"
              type="color"
              value={str("stylePopulationRuralStrokeInput", "#0000ff")}
              onChange={e => applyPopulationRuralStroke(e.target.value)}
            />
            <output id="stylePopulationRuralStrokeOutput">{str("stylePopulationRuralStrokeInput", "#0000ff")}</output>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setBarColorUrban")}>
          <td>{t("styleTab.controls.urbanColor")}</td>
          <td>
            <input
              id="stylePopulationUrbanStrokeInput"
              type="color"
              value={str("stylePopulationUrbanStrokeInput", "#ff0000")}
              onChange={e => applyPopulationUrbanStroke(e.target.value)}
            />
            <output id="stylePopulationUrbanStrokeOutput">{str("stylePopulationUrbanStrokeInput", "#ff0000")}</output>
          </td>
        </tr>
      </tbody>

      <tbody id="styleTexture" style={{ display: visibility.styleTexture ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectTextureImageBig")}>
          <td>{t("styleTab.controls.image")}</td>
          <td>
            <select
              id="styleTextureInput"
              value={str("styleTextureInput")}
              onChange={e => applyTextureSelect(e.target.value)}
            >
              <option value="">{t("styleTab.controls.noTexture")}</option>
              <option value="./images/textures/folded-paper-big.jpg">{t("styleTab.controls.foldedPaperBig")}</option>
              <option value="./images/textures/folded-paper-small.jpg">
                {t("styleTab.controls.foldedPaperSmall")}
              </option>
              <option value="./images/textures/gray-paper.jpg">{t("styleTab.controls.grayPaper")}</option>
              <option value="./images/textures/soiled-paper.jpg">{t("styleTab.controls.soiledPaperHorizontal")}</option>
              <option value="./images/textures/soiled-paper-vertical.jpg">
                {t("styleTab.controls.soidedPaperVertical")}
              </option>
              <option value="./images/textures/plaster.jpg">{t("styleTab.controls.plaster")}</option>
              <option value="./images/textures/ocean.jpg">{t("styleTab.controls.ocean")}</option>
              <option value="./images/textures/antique-small.jpg">{t("styleTab.controls.antiqueSmall")}</option>
              <option value="./images/textures/antique-big.jpg">{t("styleTab.controls.antiqueBig")}</option>
              <option value="./images/textures/pergamena-small.jpg">{t("styleTab.controls.pergamenaSmall")}</option>
              <option value="./images/textures/marble-big.jpg">{t("styleTab.controls.marbleBig")}</option>
              <option value="./images/textures/marble-small.jpg">{t("styleTab.controls.marbleSmall")}</option>
              <option value="./images/textures/marble-blue-small.jpg">{t("styleTab.controls.marbleBlue")}</option>
              <option value="./images/textures/marble-blue-big.jpg">{t("styleTab.controls.marbleBlueBig")}</option>
              <option value="./images/textures/stone-small.jpg">{t("styleTab.controls.stoneSmall")}</option>
              <option value="./images/textures/stone-big.jpg">{t("styleTab.controls.stoneBig")}</option>
              <option value="./images/textures/timbercut-small.jpg">{t("styleTab.controls.timberCutSmall")}</option>
              <option value="./images/textures/timbercut-big.jpg">{t("styleTab.controls.timberCutBig")}</option>
              <option value="./images/textures/mars-small.jpg">{t("styleTab.controls.marsSmall")}</option>
              <option value="./images/textures/mars-big.jpg">{t("styleTab.controls.marsBig")}</option>
              <option value="./images/textures/mercury-small.jpg">{t("styleTab.controls.mercurySmall")}</option>
              <option value="./images/textures/mercury-big.jpg">{t("styleTab.controls.mercuryBig")}</option>
              <option value="./images/textures/mauritania-small.jpg">{t("styleTab.controls.mauritaniaSmall")}</option>
              <option value="./images/textures/iran-small.jpg">{t("styleTab.controls.iranSmall")}</option>
              <option value="./images/textures/spain-small.jpg">{t("styleTab.controls.spainSmall")}</option>
              {textureCustomOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              data-tip={t("styleTab.controls.clickProvideUrlImage")}
              className="icon-plus sideButton"
              onClick={() => textureProvideURL()}
              type="button"
            ></button>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.shiftTextureAxes")}>
          <td>{t("styleTab.controls.shiftAxes")}</td>
          <td>
            <input
              id="styleTextureShiftX"
              type="number"
              value={num("styleTextureShiftX", "0")}
              data-tip={t("styleTab.controls.shiftTextureXAxis")}
              onChange={e => applyTextureShiftX(e.target.value)}
            />
            <input
              id="styleTextureShiftY"
              type="number"
              value={num("styleTextureShiftY", "0")}
              data-tip={t("styleTab.controls.shiftTextureYAxis")}
              onChange={e => applyTextureShiftY(e.target.value)}
            />
          </td>
        </tr>
      </tbody>

      <tbody id="styleVignette" style={{ display: visibility.styleVignette ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectPrecreatedVignette")}>
          <td>{t("styleTab.controls.preset")}</td>
          <td>
            <select id="styleVignettePreset" onChange={e => applyVignettePreset(e.target.value)}>
              {Object.keys(VIGNETTE_PRESETS).map(preset => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
            </select>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.vignetteRectanglePositionPercents")}>
          <td>{t("styleTab.controls.position")}</td>
          <td className="d-flex">
            <div>
              <span>x </span>
              <input
                id="styleVignetteX"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={num("styleVignetteX")}
                onChange={e => applyVignetteX(e.target.value)}
              />
              <span>{t("styleTab.controls.width")}</span>
              <input
                id="styleVignetteWidth"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={num("styleVignetteWidth")}
                onChange={e => applyVignetteWidth(e.target.value)}
              />
            </div>
            <div>
              <span>y </span>
              <input
                id="styleVignetteY"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={num("styleVignetteY")}
                onChange={e => applyVignetteY(e.target.value)}
              />
              <span>{t("styleTab.controls.height")} </span>
              <input
                id="styleVignetteHeight"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={num("styleVignetteHeight")}
                onChange={e => applyVignetteHeight(e.target.value)}
              />
            </div>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setVignetteXY")}>
          <td>{t("styleTab.controls.radius")}</td>
          <td>
            <span>x </span>
            <input
              id="styleVignetteRx"
              type="number"
              min="0"
              max="50"
              value={num("styleVignetteRx")}
              onChange={e => applyVignetteRx(e.target.value)}
            />
            <span>y </span>
            <input
              id="styleVignetteRy"
              type="number"
              min="0"
              max="50"
              value={num("styleVignetteRy")}
              onChange={e => applyVignetteRy(e.target.value)}
            />
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setVignetteBluePropagation")}>
          <td>{t("styleTab.controls.blur")}</td>
          <td>{slider("styleVignetteBlur", "0", "400", "1")}</td>
        </tr>
      </tbody>

      <tbody id="styleOcean" style={{ display: visibility.styleOcean ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectOceanPattern")}>
          <td>{t("styleTab.controls.pattern")}</td>
          <td>
            <select
              id="styleOceanPattern"
              value={str("styleOceanPattern")}
              onChange={e => applyOceanPattern(e.target.value)}
            >
              <option value="">{t("styleTab.controls.noPattern")}</option>
              <option value="./images/pattern1.png">{t("styleTab.controls.pattern1")}</option>
              <option value="./images/pattern2.png">{t("styleTab.controls.pattern2")}</option>
              <option value="./images/pattern3.png">{t("styleTab.controls.pattern3")}</option>
              <option value="./images/pattern4.png">{t("styleTab.controls.pattern4")}</option>
              <option value="./images/pattern5.png">{t("styleTab.controls.pattern5")}</option>
              <option value="./images/pattern6.png">{t("styleTab.controls.pattern6")}</option>
              <option value="./images/kiwiroo.png">{t("styleTab.controls.kiwiroo")}</option>
            </select>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setOceanPatternOpacity")}>
          <td>{t("styleTab.controls.patternOpacity")}</td>
          <td>{slider("styleOceanPatternOpacity", "0", "1", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.defineCoastOutlineContours")}>
          <td>{t("styleTab.controls.oceanLayers")}</td>
          <td>
            <select id="outlineLayers" value={str("outlineLayers")} onChange={e => applyOutlineLayers(e.target.value)}>
              <option value="none">{t("styleTab.controls.noOutline")}</option>
              <option value="random">{t("styleTab.controls.random")}</option>
              <option value="-6,-3,-1">{t("styleTab.controls.standard3")}</option>
              <option value="-6,-4,-2">{t("styleTab.controls.indented3")}</option>
              <option value="-9,-6,-3,-1">{t("styleTab.controls.standard4")}</option>
              <option value="-6,-5,-4,-3,-2,-1">{t("styleTab.controls.smooth6")}</option>
              <option value="-9,-8,-7,-6,-5,-4,-3,-2,-1">{t("styleTab.controls.smooth9")}</option>
            </select>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setOceanColor")}>
          <td>{t("styleTab.controls.color")}</td>
          <td>
            <input
              id="styleOceanFill"
              type="color"
              value={str("styleOceanFill", "#466eab")}
              onChange={e => applyOceanFill(e.target.value)}
            />
            <output id="styleOceanFillOutput">{str("styleOceanFill", "#466eab")}</output>
          </td>
        </tr>
      </tbody>

      <tbody id="styleBurgIcons" style={{ display: visibility.styleBurgIcons ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectGroupIcon")}>
          <td>{t("styleTab.controls.icon")}</td>
          <td>
            <select
              id="styleBurgIconsIcon"
              value={str("styleBurgIconsIcon")}
              onChange={e => applyBurgIconsIcon(e.target.value)}
            >
              <option value="#icon-circle">{t("styleTab.controls.circle")}</option>
              <option value="#icon-square">{t("styleTab.controls.square")}</option>
              <option value="#icon-triangle">{t("styleTab.controls.triangle")}</option>
              <option value="#icon-cross">{t("styleTab.controls.cross")}</option>
              <option value="#icon-star">{t("styleTab.controls.star")}</option>
              <option value="#icon-circled">{t("styleTab.controls.circled")}</option>
              <option value="#icon-squared">{t("styleTab.controls.squared")}</option>
              <option value="#icon-star-circled">{t("styleTab.controls.starCircled")}</option>
              <option value="#icon-star-circled-empty">{t("styleTab.controls.starCircledEmpty")}</option>
              <option value="#icon-star-squared">{t("styleTab.controls.starSquared")}</option>
              <option value="#icon-watabou-capital">{t("styleTab.controls.watabouCapital")}</option>
              <option value="#icon-watabou-city">{t("styleTab.controls.watabouCity")}</option>
              <option value="#icon-watabou-town">{t("styleTab.controls.watabouTown")}</option>
              <option value="#icon-watabou-village">{t("styleTab.controls.watabouVillage")}</option>
              <option value="#icon-watabou-hamlet">{t("styleTab.controls.watabouHamlet")}</option>
              <option value="#icon-watabou-fort">{t("styleTab.controls.watabouFort")}</option>
              <option value="#icon-watabou-monastery">{t("styleTab.controls.watabouMonastery")}</option>
              <option value="#icon-watabou-caravanserai">{t("styleTab.controls.watabouCaravanserai")}</option>
              <option value="#icon-watabou-post">{t("styleTab.controls.watabouTradePost")}</option>
            </select>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setIconSize")}>
          <td>{t("styleTab.controls.iconSize")}</td>
          <td>{slider("styleBurgIconsIconSize", "0.01", "20", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setIconStrokeLinejoin")}>
          <td>{t("styleTab.controls.strokeLinejoin")}</td>
          <td>
            <select
              id="styleBurgIconsStrokeLinejoin"
              value={str("styleBurgIconsStrokeLinejoin")}
              onChange={e => applyBurgIconsLinejoin(e.target.value)}
            >
              <option value="inherit">{t("styleTab.controls.inherit")}</option>
              <option value="butt">{t("styleTab.controls.butt")}</option>
              <option value="round">{t("styleTab.controls.round")}</option>
              <option value="square">{t("styleTab.controls.square")}</option>
            </select>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.defineTransparencyFillColor")}>
          <td>{t("styleTab.controls.fillOpacity")}</td>
          <td>{slider("styleBurgIconsFillOpacity", "0", "1", ".01")}</td>
        </tr>
      </tbody>

      <tbody id="styleGrid" style={{ display: visibility.styleGrid ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectGridOverlayType")}>
          <td>{t("styleTab.controls.type")}</td>
          <td>
            <select id="styleGridType" value={str("styleGridType")} onChange={e => applyGridType(e.target.value)}>
              <option value="pointyHex">{t("styleTab.controls.hexGridPointy")}</option>
              <option value="flatHex">{t("styleTab.controls.hexGridFlat")}</option>
              <option value="square">{t("styleTab.controls.squareGrid")}</option>
              <option value="square45deg">{t("styleTab.controls.square45DegreesGrid")}</option>
              <option value="squareTruncated">{t("styleTab.controls.truncatedSquareGrid")}</option>
              <option value="squareTetrakis">{t("styleTab.controls.tetrakisSquareGrid")}</option>
              <option value="triangleHorizontal">{t("styleTab.controls.triangleGridHorizontal")}</option>
              <option value="triangleVertical">{t("styleTab.controls.triangleGridVertical")}</option>
              <option value="trihexagonal">{t("styleTab.controls.trihexagonalGrid")}</option>
              <option value="rhombille">{t("styleTab.controls.rhombilleGrid")}</option>
            </select>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setGridCellsScale")}>
          <td>{t("styleTab.controls.scale")}</td>
          <td>
            <input
              id="styleGridScale"
              type="number"
              min=".1"
              max="10"
              step=".01"
              value={num("styleGridScale", "1")}
              onChange={e => applyGridScale(e.target.value)}
            />
            <output id="styleGridSizeFriendly" data-tip={t("styleTab.controls.distanceBetweenGridCell")}>
              {str("styleGridSizeFriendly")}
            </output>
            <a
              href="https://github.com/Azgaar/Fantasy-Map-Generator/wiki/Scale-and-distance#grids"
              target="_blank"
              rel="noopener"
            >
              <span data-tip={t("styleTab.controls.openWikiArticleScale")} className="icon-info-circled pointer"></span>
            </a>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.shiftElementAxes")}>
          <td>{t("styleTab.controls.shiftAxes")}</td>
          <td>
            <input
              id="styleGridShiftX"
              type="number"
              data-tip={t("styleTab.controls.shiftXAxisPixels")}
              value={num("styleGridShiftX")}
              onChange={e => applyGridShiftX(e.target.value)}
            />
            <input
              id="styleGridShiftY"
              type="number"
              data-tip={t("styleTab.controls.shiftYAxisPixels")}
              value={num("styleGridShiftY")}
              onChange={e => applyGridShiftY(e.target.value)}
            />
          </td>
        </tr>
      </tbody>

      <tbody id="styleCompass" style={{ display: visibility.styleCompass ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setWindCompassRose")}>
          <td>{t("styleTab.controls.size")}</td>
          <td>{slider("styleCompassSizeInput", ".02", "1", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.shiftWindCompassRose")}>
          <td>{t("styleTab.controls.shiftAxes")}</td>
          <td>
            <input
              id="styleCompassShiftX"
              type="number"
              value={num("styleCompassShiftX", "80")}
              data-tip={t("styleTab.controls.shiftXAxisPixels")}
              onChange={e => applyCompassShiftX(e.target.value)}
            />
            <input
              id="styleCompassShiftY"
              type="number"
              value={num("styleCompassShiftY", "80")}
              onChange={e => applyCompassShiftY(e.target.value)}
            />
          </td>
        </tr>
      </tbody>

      <tbody id="styleRelief" style={{ display: visibility.styleRelief ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectSetReliefIcons")}>
          <td>{t("styleTab.controls.style")}</td>
          <td>
            <select id="styleReliefSet" value={str("styleReliefSet")} onChange={e => applyReliefSet(e.target.value)}>
              <option value="simple">{t("styleTab.controls.simple")}</option>
              <option value="gray">{t("styleTab.controls.gray")}</option>
              <option value="colored">{t("styleTab.controls.colored")}</option>
            </select>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.defineSizeReliefIcons")}>
          <td>{t("styleTab.controls.size")}</td>
          <td>{slider("styleReliefSize", ".2", "4", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.defineDensityReliefIcons")}>
          <td>{t("styleTab.controls.density")}</td>
          <td>{slider("styleReliefDensity", ".3", ".8", ".01")}</td>
        </tr>
      </tbody>

      <tbody id="styleFill" style={{ display: visibility.styleFill ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setFillColor")}>
          <td>{t("styleTab.controls.fillColor")}</td>
          <td>
            <input
              id="styleFillInput"
              type="color"
              value={str("styleFillInput", "#5E4FA2")}
              onChange={e => applyFillColor(e.target.value)}
            />
            <output id="styleFillOutput">{str("styleFillInput", "#5E4FA2")}</output>
          </td>
        </tr>
      </tbody>

      <tbody id="styleStroke" style={{ display: visibility.styleStroke ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setStrokeColor")}>
          <td>{t("styleTab.controls.strokeColor")}</td>
          <td>
            <input
              id="styleStrokeInput"
              type="color"
              value={str("styleStrokeInput", "#5E4FA2")}
              onChange={e => applyStrokeColor(e.target.value)}
            />
            <output id="styleStrokeOutput">{str("styleStrokeInput", "#5E4FA2")}</output>
          </td>
        </tr>
      </tbody>

      <tbody id="styleStrokeWidth" style={{ display: visibility.styleStrokeWidth ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setStrokeWidth")}>
          <td>{t("styleTab.controls.strokeWidth")}</td>
          <td>{slider("styleStrokeWidthInput", "0", "10", ".01")}</td>
        </tr>
      </tbody>

      <tbody id="styleLetterSpacing" style={{ display: visibility.styleLetterSpacing ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setLetterSpacing")}>
          <td>{t("styleTab.controls.letterSpacing")}</td>
          <td>{slider("styleLetterSpacingInput", "-1", "10", ".01")}</td>
        </tr>
      </tbody>

      <tbody id="styleStrokeDash" style={{ display: visibility.styleStrokeDash ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setStrokeDashArray")}>
          <td>{t("styleTab.controls.strokeDash")}</td>
          <td>
            <input
              id="styleStrokeDasharrayInput"
              type="text"
              value={str("styleStrokeDasharrayInput", "1 2")}
              onChange={e => applyStrokeDasharray(e.target.value)}
            />
            <select
              id="styleStrokeLinecapInput"
              value={str("styleStrokeLinecapInput", "inherit")}
              onChange={e => applyStrokeLinecap(e.target.value)}
            >
              <option value="inherit">{t("styleTab.controls.inherit")}</option>
              <option value="butt">{t("styleTab.controls.butt")}</option>
              <option value="round">{t("styleTab.controls.round")}</option>
              <option value="square">{t("styleTab.controls.square")}</option>
            </select>
          </td>
        </tr>
      </tbody>

      <tbody id="styleShadow" style={{ display: visibility.styleShadow ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setTextShadow")}>
          <td>{t("styleTab.controls.textShadow")}</td>
          <td>
            <input
              id="styleShadowInput"
              type="text"
              value={str("styleShadowInput")}
              onChange={e => applyShadow(e.target.value)}
            />
          </td>
        </tr>
      </tbody>

      <tbody id="styleFont" style={{ display: visibility.styleFont ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectFont")}>
          <td>{t("styleTab.controls.font")}</td>
          <td>
            <select
              id="styleSelectFont"
              value={str("styleSelectFont")}
              onChange={e => {
                useStyleState.getState().updateValue("styleSelectFont", e.target.value);
                changeFont();
              }}
            >
              {fonts.map(f => (
                <option key={f.family} value={f.family} style={{ fontFamily: f.family }}>
                  {f.family}
                </option>
              ))}
              {(options.styleSelectFont ?? []).map(f => (
                <option key={f.value} value={f.value} style={{ fontFamily: f.value }}>
                  {f.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              id="styleFontAdd"
              data-tip={t("styleTab.controls.addFont")}
              className="icon-plus sideButton"
              onClick={() => openDialog("addFontDialog")}
            ></button>
          </td>
        </tr>
      </tbody>

      <tbody id="styleSize" style={{ display: visibility.styleSize ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setFontSize")}>
          <td>{t("styleTab.controls.fontSize")}</td>
          <td>
            <button
              type="button"
              id="styleFontPlus"
              data-tip={t("styleTab.controls.increaseFont")}
              className="whiteButton"
              onClick={applyFontSizePlus}
            >
              +
            </button>
            <button
              type="button"
              id="styleFontMinus"
              data-tip={t("styleTab.controls.descreaseFont")}
              className="whiteButton"
              onClick={applyFontSizeMinus}
            >
              -
            </button>
            <input
              id="styleFontSize"
              type="number"
              min=".5"
              max="100"
              step=".1"
              value={num("styleFontSize")}
              onChange={e => applyFontSize(e.target.value)}
            />
          </td>
        </tr>
      </tbody>

      <tbody id="styleFontShift" style={{ display: visibility.styleFontShift ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setLabelShiftAlong")}>
          <td>{t("styleTab.controls.labelShift")}</td>
          <td>
            <input
              id="styleFontShiftX"
              data-tip={t("styleTab.controls.setLabelShiftAlong2")}
              type="number"
              min="-5"
              max="5"
              step=".01"
              value={num("styleFontShiftX")}
              onChange={e => applyFontShiftX(e.target.value)}
            />
            <input
              id="styleFontShiftY"
              data-tip={t("styleTab.controls.setLabelShiftAlong2")}
              type="number"
              min="-5"
              max="5"
              step=".01"
              value={num("styleFontShiftY")}
              onChange={e => applyFontShiftY(e.target.value)}
            />
          </td>
        </tr>
      </tbody>

      <tbody id="styleCoastline" style={{ display: visibility.styleCoastline ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.allowSystemApplyFilter")}>
          <td colSpan={2}>
            <input
              id="styleCoastlineAuto"
              className="checkbox"
              type="checkbox"
              checked={bool("styleCoastlineAuto")}
              onChange={e => applyCoastlineAuto(e.target.checked)}
            />
            <label htmlFor="styleCoastlineAuto" className="checkbox-label">
              {t("styleTab.controls.automaticallyChangeFilterZoom")}
            </label>
          </td>
        </tr>
      </tbody>

      <tbody id="styleTemperature" style={{ display: visibility.styleTemperature ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.defineTransparencyTemperatureLeyer")}>
          <td>{t("styleTab.controls.fillOpacity")}</td>
          <td>{slider("styleTemperatureFillOpacityInput", "0", "1", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setLabelsSize")}>
          <td>{t("styleTab.controls.labelsSize")}</td>
          <td>{slider("styleTemperatureFontSizeInput", "0", "30", "1")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setLabelsColor")}>
          <td>{t("styleTab.controls.labelsColor")}</td>
          <td>
            <input
              id="styleTemperatureFillInput"
              type="color"
              value={str("styleTemperatureFillInput", "#000000")}
              onChange={e => applyTemperatureFill(e.target.value)}
            />
            <output id="styleTemperatureFillOutput">{str("styleTemperatureFillInput", "#000000")}</output>
          </td>
        </tr>
      </tbody>

      <tbody id="styleStates" style={{ display: visibility.styleStates ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setStatesFillOpacity")}>
          <td>{t("styleTab.controls.bodyOpacity")}</td>
          <td>{slider("styleStatesBodyOpacity", "0", "1", "0.01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.selectFilterStatesFill")}>
          <td>{t("styleTab.controls.bodyFilter")}</td>
          <td>
            <select
              id="styleStatesBodyFilter"
              value={str("styleStatesBodyFilter")}
              onChange={e => applyStatesBodyFilter(e.target.value)}
            >
              {statesBodyFilterOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </td>
        </tr>

        <tr>
          <td>{t("styleTab.controls.haloOnlyRenderedIf")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setStatesHaloEffect")}>
          <td>{t("styleTab.controls.haloWidth")}</td>
          <td>{slider("styleStatesHaloWidth", "0", "30", "0.1")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setStatesHaloEffect2")}>
          <td>{t("styleTab.controls.haloOpacity")}</td>
          <td>{slider("styleStatesHaloOpacity", "0", "1", "0.01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.selectHaloEffectPower")}>
          <td>{t("styleTab.controls.haloBlur")}</td>
          <td>{slider("styleStatesHaloBlur", "0", "10", "0.01")}</td>
        </tr>
      </tbody>

      <tbody id="styleArmies" style={{ display: visibility.styleArmies ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setFillTransparencySet")}>
          <td>{t("styleTab.controls.fillOpacity")}</td>
          <td>{slider("styleArmiesFillOpacity", "0", "1", ".01")}</td>
        </tr>
        <tr data-tip={t("styleTab.controls.setRegimentBoxSize")}>
          <td>{t("styleTab.controls.boxSize")}</td>
          <td>{slider("styleArmiesSize", "0", "10", ".1")}</td>
        </tr>
      </tbody>

      <tbody id="styleEmblems" style={{ display: visibility.styleEmblems ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setStateEmblemsSize")}>
          <td>{t("styleTab.controls.stateSize")}</td>
          <td>{slider("emblemsStateSizeInput", "0", "5", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setProvinceEmblemsSize")}>
          <td>{t("styleTab.controls.provinceSize")}</td>
          <td>{slider("emblemsProvinceSizeInput", "0", "5", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setBurgEmblemsSize")}>
          <td>{t("styleTab.controls.burgSize")}</td>
          <td>{slider("emblemsBurgSizeInput", "0", "5", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.allowSystemHideEmblem")}>
          <td colSpan={2}>
            <input id="hideEmblems" className="checkbox" type="checkbox" onChange={() => invokeActiveZooming()} />
            <label htmlFor="hideEmblems" className="checkbox-label">
              {t("styleTab.controls.toggleVisibilityAutomatically")}
            </label>
          </td>
        </tr>
      </tbody>

      <tbody id="styleFilter" style={{ display: visibility.styleFilter ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.selectFilterElementPlease")}>
          <td>{t("styleTab.controls.filter")}</td>
          <td>
            <select
              id="styleFilterInput"
              value={str("styleFilterInput")}
              onChange={e => applyStyleFilter(e.target.value)}
            >
              {filterOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </td>
        </tr>
      </tbody>

      <tbody id="styleClipping" style={{ display: visibility.styleClipping ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setClippingOnlyNon")}>
          <td>{t("styleTab.controls.clipping")}</td>
          <td>
            <select
              id="styleClippingInput"
              value={str("styleClippingInput")}
              onChange={e => applyClipping(e.target.value)}
            >
              <option value="">{t("styleTab.controls.noClipping")}</option>
              <option value="url(#land)">{t("styleTab.controls.clipWater")}</option>
              <option value="url(#water)">{t("styleTab.controls.clipLand")}</option>
            </select>
          </td>
        </tr>
      </tbody>

      <tbody id="styleMarkers" style={{ display: visibility.styleMarkers ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.tryKeepSameSize")}>
          <td colSpan={2}>
            <input
              id="styleRescaleMarkers"
              className="checkbox"
              type="checkbox"
              checked={bool("styleRescaleMarkers")}
              onChange={e => applyRescaleMarkers(e.target.checked)}
            />
            <label htmlFor="styleRescaleMarkers" className="checkbox-label">
              {t("styleTab.controls.keepInitialSizeZoom")}
            </label>
          </td>
        </tr>
      </tbody>

      <tbody id="styleVisibility" style={{ display: visibility.styleVisibility ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.completelyHideSelectedLabels")}>
          <td colSpan={2}>
            <input
              id="styleLabelsHideGroup"
              className="checkbox"
              type="checkbox"
              checked={bool("styleLabelsHideGroup")}
              onChange={e => applyLabelsHideGroup(e.target.checked)}
            />
            <label htmlFor="styleLabelsHideGroup" className="checkbox-label">
              {t("styleTab.controls.hideSelectedGroup")}
            </label>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.allowSystemHideLabels")}>
          <td colSpan={2}>
            <input
              id="hideLabels"
              className="checkbox"
              type="checkbox"
              checked={hideLabels}
              onChange={e => {
                setPreference("hideLabels", e.target.checked);
                invokeActiveZooming();
              }}
            />
            <label htmlFor="hideLabels" className="checkbox-label">
              {t("styleTab.controls.toggleVisibilityAutomatically")}
            </label>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.allowSystemRescaleLabels")}>
          <td colSpan={2}>
            <input
              id="rescaleLabels"
              className="checkbox"
              type="checkbox"
              checked={rescaleLabels}
              onChange={e => {
                setPreference("rescaleLabels", e.target.checked);
                invokeActiveZooming();
              }}
            />
            <label htmlFor="rescaleLabels" className="checkbox-label">
              {t("styleTab.controls.rescaleZoom")}
            </label>
          </td>
        </tr>
      </tbody>

      <tbody id="styleScaleBar" style={{ display: visibility.styleScaleBar ? "block" : "none" }}>
        <tr data-tip={t("styleTab.controls.setBarFontSize")}>
          <td>{t("styleTab.controls.size")}</td>
          <td>
            <span>{t("styleTab.controls.bar")} </span>
            <input
              id="styleScaleBarSize"
              type="number"
              min=".5"
              max="5"
              step=".1"
              value={num("styleScaleBarSize")}
              onChange={e => applyScaleBarInput("styleScaleBarSize", e.target.value)}
            />
            <span>{t("styleTab.controls.font")} </span>
            <input
              id="styleScaleBarFontSize"
              type="number"
              min="1"
              max="100"
              step=".1"
              value={num("styleScaleBarFontSize")}
              onChange={e => applyScaleBarInput("styleScaleBarFontSize", e.target.value)}
            />
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setPositionScaleBar")}>
          <td>{t("styleTab.controls.position")}</td>
          <td>
            <span>x </span>
            <input
              id="styleScaleBarPositionX"
              type="number"
              min="0"
              max="100"
              step="0.1"
              value={num("styleScaleBarPositionX")}
              onChange={e => applyScaleBarInput("styleScaleBarPositionX", e.target.value)}
            />
            <span>y </span>
            <input
              id="styleScaleBarPositionY"
              type="number"
              min="0"
              max="100"
              step="0.1"
              value={num("styleScaleBarPositionY")}
              onChange={e => applyScaleBarInput("styleScaleBarPositionY", e.target.value)}
            />
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.typeScaleBarLabel")}>
          <td>{t("styleTab.controls.label")}</td>
          <td>
            <input
              id="styleScaleBarLabel"
              type="text"
              value={str("styleScaleBarLabel")}
              onChange={e => applyScaleBarInput("styleScaleBarLabel", e.target.value)}
            />
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setBackgroundOpacity0")}>
          <td>{t("styleTab.controls.backOpacity")}</td>
          <td>{slider("styleScaleBarBackgroundOpacity", "0", "1", ".01")}</td>
        </tr>

        <tr data-tip={t("styleTab.controls.setBackgroundFillColor")}>
          <td>{t("styleTab.controls.backFill")}</td>
          <td>
            <input
              id="styleScaleBarBackgroundFill"
              type="color"
              value={str("styleScaleBarBackgroundFill", "#ffffff")}
              onChange={e => applyScaleBarInput("styleScaleBarBackgroundFill", e.target.value)}
            />
            <output id="styleScaleBarBackgroundFillOutput">{str("styleScaleBarBackgroundFill")}</output>
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setBackgroundStrokeColor")}>
          <td>{t("styleTab.controls.backStroke")}</td>
          <td>
            <input
              id="styleScaleBarBackgroundStroke"
              type="color"
              value={str("styleScaleBarBackgroundStroke", "#000000")}
              onChange={e => applyScaleBarInput("styleScaleBarBackgroundStroke", e.target.value)}
            />
            <output id="styleScaleBarBackgroundStrokeOutput">{str("styleScaleBarBackgroundStroke")}</output>

            <span>{t("styleTab.controls.width2")} </span>
            <input
              id="styleScaleBarBackgroundStrokeWidth"
              type="number"
              min="0"
              max="10"
              step="0.1"
              value={num("styleScaleBarBackgroundStrokeWidth")}
              onChange={e => applyScaleBarInput("styleScaleBarBackgroundStrokeWidth", e.target.value)}
            />
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.setBackgroundElementPadding")}>
          <td>{t("styleTab.controls.backPadding")}</td>
          <td className="d-flex">
            <input
              id="styleScaleBarBackgroundPaddingTop"
              type="number"
              min="0"
              max="100"
              value={num("styleScaleBarBackgroundPaddingTop")}
              onChange={e => applyScaleBarInput("styleScaleBarBackgroundPaddingTop", e.target.value)}
            />
            <input
              id="styleScaleBarBackgroundPaddingRight"
              type="number"
              min="0"
              max="100"
              value={num("styleScaleBarBackgroundPaddingRight")}
              onChange={e => applyScaleBarInput("styleScaleBarBackgroundPaddingRight", e.target.value)}
            />
            <input
              id="styleScaleBarBackgroundPaddingBottom"
              type="number"
              min="0"
              max="100"
              value={num("styleScaleBarBackgroundPaddingBottom")}
              onChange={e => applyScaleBarInput("styleScaleBarBackgroundPaddingBottom", e.target.value)}
            />
            <input
              id="styleScaleBarBackgroundPaddingLeft"
              type="number"
              min="0"
              max="100"
              value={num("styleScaleBarBackgroundPaddingLeft")}
              onChange={e => applyScaleBarInput("styleScaleBarBackgroundPaddingLeft", e.target.value)}
            />
          </td>
        </tr>

        <tr data-tip={t("styleTab.controls.selectBackgroundFilter")}>
          <td>{t("styleTab.controls.backFilter")}</td>
          <td>
            <select
              id="styleScaleBarBackgroundFilter"
              value={str("styleScaleBarBackgroundFilter")}
              onChange={e => applyScaleBarInput("styleScaleBarBackgroundFilter", e.target.value)}
            >
              {scaleBarFilterOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </td>
        </tr>
      </tbody>

      {extensionConfigs.map(config => {
        if (!config.component) return null;
        const Component = config.component;
        return (
          <Component key={config.id} visibility={visibility} values={values} applySliderChange={applySliderChange} />
        );
      })}
    </table>
  );
}
