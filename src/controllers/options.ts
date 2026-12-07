import { hsl } from "d3";
import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import { convertLegacyLatitudeToGeographic } from "@/data/earthConfig";
import {
  DEFAULT_ALLOWED_RACE_KEYS,
  parseAllowedRaceKeys,
  parseRacePersonNameMapping,
  resolveRacePersonNameMapping
} from "@/data/racePersonNameConfig";
import { setAllowedCharacterRaceKeys } from "@/extensions/characters/charactersContext";
import { Cultures } from "@/generators/cultures-generator";
import { COA } from "@/generators/emblem/generator";
import { applyCanvasSize, applyCultureSetDefaults } from "@/generators/generationPrepare";
import { Names } from "@/generators/names-generator";
import { syncSimulationClockFromOptions, syncSimulationEraFromOptions } from "@/generators/timeEngine";
import i18n from "@/i18n";
import { Cloud } from "@/io/cloud";
import { loadMapFromURL } from "@/io/load";
import { StatesRenderer } from "@/renderers";
import type { Emblem as RendererEmblem } from "@/renderers/emblem-renderer";
import { COArenderer } from "@/renderers/emblem-renderer";
import { fitMapToScreen, resizeGraphRects } from "@/services/mapViewport";
import { tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { mapName } from "@/simulation/mapOptions";
import { type AppPreferences, appPreferencesStore } from "@/state/appPreferencesStore";
import { generationRequestStore } from "@/state/generationRequestStore";
import { DEFAULT_UI_OPTIONS, keepStoredOptionValue, pickOptionValues } from "@/state/optionDefaults";
import { readStoredOption, removeStoredOption, writeStoredOption } from "@/state/optionLocks";
import { deriveRestoredOptionValues } from "@/state/restoredOptionValues";
import {
  APP_PREFERENCE_KEYS,
  GENERATION_REQUEST_KEYS,
  RESTORED_OPTION_KEYS,
  UNREQUESTED_MAP_OPTION_KEYS
} from "@/state/settingsCatalog";
import type { SettingValues } from "@/state/settingValues";
import { viewStateStore } from "@/store";
import { layerIsOn } from "@/store/layerUtils";
import { loadMapDialogStore } from "@/store/loadMapDialogState";
import { loadMapUrlDialogStore } from "@/store/loadMapUrlDialogState";
import { editMapOptions, eraShortOf } from "@/store/mapOptionsState";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import type { Burg, Culture, Province, State } from "@/types/models";
import { closeAllDialogs, closeDialogs, openAlert, openConfirm, openDialog } from "@/ui/dialogs/dialogService";
import { applyOption, locked, stored, unlock } from "@/ui/helpers/domUtils";
import { last, minmax, P, rand, rn } from "@/utils";
import { isValidCanvasDimension, isValidCanvasSize, MIN_CANVAS_HEIGHT, MIN_CANVAS_WIDTH } from "@/utils/canvasSize";
import { getElementById, getElementBySelector, getElementsBySelector } from "@/utils/nodeUtils";
import { cleanupData } from "@/versioning";
import { exportToJson as exportToJsonModule } from "./export-json";
import { followLockedRequest } from "./simulationSettings";
import { editWorld } from "./world-configurator";

// ─── Options pane show/hide ───────────────────────────────────────────────────

export function showOptions(event?: Event): void {
  viewStateStore.getState().setMenuOpen(true);
  if (event) event.stopPropagation();
}

export function hideOptions(event?: Event): void {
  viewStateStore.getState().setMenuOpen(false);
  if (event) event.stopPropagation();
}

export function toggleOptions(event?: Event): void {
  const isOpen = viewStateStore.getState().isMenuOpen;
  viewStateStore.getState().setMenuOpen(!isOpen);
  if (event) event.stopPropagation();
}

// ─── "New Map!" hover panel ───────────────────────────────────────────────────

// ─── Patreon supporters ────────────────────────────────────────────────────────

export async function showSupporters(): Promise<void> {
  const url = `${import.meta.env.BASE_URL}modules/dynamic/supporters.js`;
  const mod = (await import(/* @vite-ignore */ url)) as { supporters: string };
  const list = mod.supporters.split("\n").sort();
  const columns = view.svgWidth < 800 ? 2 : 5;

  openAlert(
    // i18n-ignore: markup around the supporters' names
    `<ul style='column-count: ${columns}; column-gap: 2em'>${list.map((n: string) => `<li>${n}</li>`).join("")}</ul>`,
    { title: i18n.t("messages.options.patreonSupporters") }
  );
}

// ─── Generic option change helpers ────────────────────────────────────────────

// ─── Options content listeners ────────────────────────────────────────────────

// ─── Canvas size ───────────────────────────────────────────────────────────────

function getWindowCanvasSize(): { mapWidth: number; mapHeight: number } {
  return { mapWidth: window.innerWidth, mapHeight: window.innerHeight };
}

function mapSizeInputChange(): void {
  const options = generationRequestStore.getState();
  const canvasSize = isValidCanvasSize(options)
    ? { mapWidth: options.mapWidth, mapHeight: options.mapHeight }
    : getWindowCanvasSize();
  if (!isValidCanvasSize(options)) options.setRequests(canvasSize);
  fitMapToScreen();
  writeStoredOption("mapWidth", String(canvasSize.mapWidth));
  writeStoredOption("mapHeight", String(canvasSize.mapHeight));

  const tooWide = canvasSize.mapWidth > view.svgWidth;
  const tooHigh = canvasSize.mapHeight > view.svgHeight;

  if (tooWide || tooHigh) {
    tip(
      i18n.t("messages.options.canvasLargerThanWindow", { width: view.svgWidth, height: view.svgHeight }),
      false,
      "warn",
      4000
    );
  }
}

function restoreDefaultCanvasSize(): void {
  generationRequestStore.getState().setRequests({ mapWidth: window.innerWidth, mapHeight: window.innerHeight });
  removeStoredOption("mapHeight");
  removeStoredOption("mapWidth");
  fitMapToScreen();
}

export function applyGraphSize(): void {
  applyCanvasSize(getWindowCanvasSize());
  resizeGraphRects();
}

export { fitMapToScreen, resizeGraphRects } from "@/services/mapViewport";

function toggleTranslateExtent(el: HTMLElement): void {
  el.dataset.on = String(+!+(el.dataset.on ?? "0"));
  const on = el.dataset.on;
  const { graphWidth, graphHeight } = worldContext;
  if (+on) {
    view.zoom.translateExtent([
      [-graphWidth / 2, -graphHeight / 2],
      [graphWidth * 1.5, graphHeight * 1.5]
    ]);
  } else {
    view.zoom.translateExtent([
      [0, 0],
      [graphWidth, graphHeight]
    ]);
  }
}

// ─── Voice synthesis ──────────────────────────────────────────────────────────

function testSpeaker(): void {
  const request = generationRequestStore.getState();
  const { speakerVoice } = appPreferencesStore.getState();
  const text = `${mapName()}, ${worldContext.options.year ?? request.year} ${worldContext.options.era ?? request.era}`;
  const speaker = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices();
  if (voices.length) {
    const selectedVoice = speakerVoice ? (voices.find(v => v.name === speakerVoice) ?? voices[0]) : voices[0];
    speaker.voice = selectedVoice;
  }
  speechSynthesis.speak(speaker);
}

// ─── Seed / map history ────────────────────────────────────────────────────────

function generateMapWithSeed(): void {
  if (generationRequestStore.getState().seed === worldContext.seed) {
    tip(i18n.t("messages.options.currentMapAlreadyHas"), false, "error");
    return;
  }
  regeneratePrompt({ seed: generationRequestStore.getState().seed });
}

export function showSeedHistoryDialog(): void {
  const lines = worldContext.mapHistory.map((h, i) => {
    const created = new Date(h.created).toLocaleTimeString();
    const button = `<button type="button" aria-label="${i18n.t("messages.options.restoreSeed")}" data-tip="${i18n.t("messages.options.restoreSeedTip")}" onclick="restoreSeed(${i})" class="icon-btn icon-history optionsSeedRestore"></button>`;
    const line = i18n.t("messages.options.seedLine", {
      seed: h.seed,
      button,
      width: h.width,
      height: h.height,
      template: h.template,
      created
    });
    return `<li>${line}</li>`;
  });
  openAlert(`<ol>${lines.join("")}</ol>`, { title: i18n.t("messages.options.seedHistory") });
}

export function restoreSeed(id: number): void {
  const { seed: s, width, height, template } = worldContext.mapHistory[id];
  generationRequestStore.getState().setRequests({ seed: s, mapWidth: width, mapHeight: height, template });

  if (locked("template")) unlock("template");

  regeneratePrompt({ seed: s });
}

export function copyMapURL(): void {
  const lockedCount = getElementsBySelector<HTMLElement>("i.icon-lock").length;
  const { graphWidth, graphHeight } = worldContext;
  const search = `?seed=${worldContext.seed}&width=${graphWidth}&height=${graphHeight}${lockedCount ? "" : "&options=default"}`;
  navigator.clipboard
    .writeText(location.host + location.pathname + search)
    .then(() => tip(i18n.t("messages.options.mapUrlCopiedClipboard"), false, "success", 3000))
    .catch((err: Error) => tip(i18n.t("messages.options.couldCopyUrl", { err }), false, "error", 5000));
}

export const cellsDensityMap: Record<number, number> = {
  1: 1000,
  2: 2000,
  3: 5000,
  4: 10000,
  5: 20000,
  6: 30000,
  7: 40000,
  8: 50000,
  9: 60000,
  10: 70000,
  11: 80000,
  12: 90000,
  13: 100000
};

export function changeCellsDensity(value: number): void {
  generationRequestStore.getState().setRequests({ points: value });
  // const cells = cellsDensityMap[value] || +(10000);
  // pointsOutputFormatted.value = `${cells / 1000}K`;
  // pointsOutputFormatted.style.color = getCellsDensityColor(cells);
}

export function getCellsDensityColor(cells: number): string {
  return cells > 50000 ? "#b12117" : cells !== 10000 ? "#dfdf12" : "#053305";
}

// ─── Options changes ───────────────────────────────────────────────────────────

function changeCultureSet(): void {
  applyCultureSetDefaults();
}

function changeEmblemShape(emblemShape: string): void {
  const specificShape = ["culture", "state", "random"].includes(emblemShape) ? null : emblemShape;
  if (emblemShape === "random")
    (worldContext.pack.cultures as Culture[])
      .filter(c => !c.removed)
      .forEach(c => {
        c.shield = Cultures.getRandomShield();
      });

  const rerenderCOA = (id: string, coa: RendererEmblem) => {
    const coaEl = getElementById<SVGGElement>(id);
    if (!coaEl) return;
    coaEl.remove();
    COArenderer.trigger(id, coa);
  };

  (worldContext.pack.states as State[]).forEach(state => {
    if (!state.i || state.removed || !state.coa || state.coa.custom) return;
    const newShield = specificShape || COA.getShield(state.culture);
    if (newShield === state.coa.shield) return;
    state.coa.shield = newShield;
    rerenderCOA(`stateCOA${state.i}`, state.coa);
  });

  (worldContext.pack.provinces as Province[]).forEach(province => {
    if (!province.i || province.removed || !province.coa || province.coa.custom) return;
    const culture = worldContext.pack.cells.culture[province.center];
    const newShield = specificShape || COA.getShield(culture, province.state);
    if (newShield === province.coa.shield) return;
    province.coa.shield = newShield;
    rerenderCOA(`provinceCOA${province.i}`, province.coa);
  });

  worldContext.pack.burgs.forEach((burg: Burg) => {
    if (!burg.i || burg.removed || !burg.coa || burg.coa.custom) return;
    const newShield = specificShape || COA.getShield(burg.culture ?? 0, burg.state);
    if (newShield === burg.coa.shield) return;
    burg.coa.shield = newShield;
    rerenderCOA(`burgCOA${burg.i}`, burg.coa);
  });
}

function changeStatesNumber(value: string): void {
  /* statesNumber style removed */
  view.burgLabels.select("#capital").attr("data-size", Math.max(rn(6 - +value / 20), 3));
  view.labels.select("#countries").attr("data-size", Math.max(rn(18 - +value / 6), 4));
}

function changeUiSize(value: number): void {
  if (Number.isNaN(value) || value < 0.5) return;

  const max = getUImaxSize();
  if (value > max) value = max;

  appPreferencesStore.getState().setPreferences({ uiSize: value });
  const newSize = `${rn(value * 10, 2)}px`;
  getElementBySelector<HTMLElement>("body")!.style.fontSize = newSize;
  document.documentElement.style.fontSize = newSize;
}

function getUImaxSize(): number {
  return rn(Math.min(window.innerHeight / 465, window.innerWidth / 302), 1);
}

function changeTooltipSize(value: string): void {
  const tooltip = getElementById("tooltip");
  if (tooltip) tooltip.style.fontSize = `calc(${value}px + 0.5vw)`;
}

// ─── Theme / color ─────────────────────────────────────────────────────────────

function restoreDefaultThemeColor(): void {
  removeStoredOption("themeColor");
  changeDialogsTheme(DEFAULT_UI_OPTIONS.themeColor, String(appPreferencesStore.getState().transparency));
}

function restoreDefaultRadarChartColor(): void {
  removeStoredOption("radarChartColor");
  appPreferencesStore.getState().setPreferences({ radarChartColor: DEFAULT_UI_OPTIONS.radarChartColor });
}

export function changeThemeHue(hue: string): void {
  const { themeColor, transparency } = appPreferencesStore.getState();
  const { s, l } = hsl(themeColor);
  const newColor = hsl(+hue, s, l).formatHex();
  changeDialogsTheme(newColor, String(transparency));
}

function changeDialogsTheme(themeColor: string, transparency: string): void {
  appPreferencesStore.getState().setPreferences({ transparency: +transparency });
  const alpha = (100 - +transparency) / 100;
  const alphaReduced = Math.min(alpha + 0.3, 1);

  const resolvedThemeColor = themeColor || DEFAULT_UI_OPTIONS.themeColor;
  const { h, s, l } = hsl(resolvedThemeColor);
  appPreferencesStore.getState().setPreferences({ themeColor: resolvedThemeColor });

  const getRGBA = (hue: number, saturation: number, lightness: number, a: number): string => {
    return hsl(hue, saturation, lightness, a).toString();
  };

  const theme: Array<{
    name: string;
    value?: number;
    h?: number;
    s?: number;
    l?: number;
    alpha?: number;
    alphaReduced?: number;
  }> = [
    { name: "--bg-opacity", value: alpha },
    { name: "--bg-main", h, s, l, alpha },
    { name: "--bg-lighter", h, s, l: l + 0.02, alpha },
    { name: "--bg-light", h, s: s - 0.02, l: l + 0.06, alpha },
    { name: "--bg-light-solid", h, s: s - 0.02, l: l + 0.06, alpha: 1 },
    { name: "--light-solid", h, s: s + 0.01, l: l + 0.05, alpha: 1 },
    { name: "--dark-solid", h, s, l: l - 0.2, alpha: 1 },
    { name: "--header", h, s, l: l - 0.03, alpha: alphaReduced },
    { name: "--header-active", h, s, l: l - 0.09, alpha: alphaReduced },
    { name: "--bg-disabled", h, s: s - 0.04, l: l + 0.09, alphaReduced },
    { name: "--bg-dialogs", h: 0, s: 0, l: 0.98, alpha }
  ];

  const sx = document.documentElement.style;
  theme.forEach(({ name, value, h: th, s: ts, l: tl, alpha: ta }) => {
    if (value !== undefined) sx.setProperty(name, String(value));
    else sx.setProperty(name, getRGBA(th!, ts!, tl!, ta!));
  });
}

// ─── Zoom extent ──────────────────────────────────────────────────────────────

function changeZoomExtent(value: string): void {
  const store = appPreferencesStore.getState();
  let curMin = store.zoomExtentMin;
  let curMax = store.zoomExtentMax;
  if (curMin > curMax) [curMin, curMax] = [curMax, curMin];
  const min = Math.max(curMin, 0.01);
  const max = Math.min(curMax, 200);
  store.setPreferences({ zoomExtentMin: min, zoomExtentMax: max });
  view.zoom.scaleExtent([min, max]);
  const scale = minmax(+value, 0.01, 200);
  view.zoom.scaleTo(view.svg, scale);
}

function restoreDefaultZoomExtent(): void {
  const { zoomExtentMin, zoomExtentMax } = DEFAULT_UI_OPTIONS;
  appPreferencesStore.getState().setPreferences({ zoomExtentMin, zoomExtentMax });
  view.zoom.scaleExtent([zoomExtentMin, zoomExtentMax]).scaleTo(view.svg, zoomExtentMin);
}

// ─── Apply stored options ─────────────────────────────────────────────────────

export function applyStoredOptions(): void {
  const request = generationRequestStore.getState();
  const storedMapWidth = stored("mapWidth");
  const storedMapHeight = stored("mapHeight");
  const storedCanvasSize = {
    mapWidth: Number(storedMapWidth),
    mapHeight: Number(storedMapHeight)
  };

  if (storedMapWidth === null || storedMapHeight === null || !isValidCanvasSize(storedCanvasSize)) {
    request.setRequests(getWindowCanvasSize());
    removeStoredOption("mapWidth");
    removeStoredOption("mapHeight");
  } else {
    request.setRequests(storedCanvasSize);
  }

  const heightmapId = stored("template");
  if (heightmapId) {
    request.setRequest("template", heightmapId);
  }

  const loadedOptions: Partial<SettingValues> = {};

  // Every Options panel lock control and the non-lock preferences this start-up path owns
  // are marked `restoreOnStart` in the settings catalog: a lock promises that its latest value
  // survives a browser reload.
  type PersistedOptionKey = (typeof RESTORED_OPTION_KEYS)[number];

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    // Style presets are a library of their own, not settings (`style<Name>` keys).
    if (key.slice(0, 5) === "style") applyOption(getElementById<HTMLSelectElement>("stylePreset")!, key, key.slice(5));
  }

  for (const key of RESTORED_OPTION_KEYS) {
    if (readStoredOption(key) === null) continue;
    const value = stored(key)!;

    if (key === "points") changeCellsDensity(+value);

    const parsedValue =
      key === "gunpowderEraEnabled" ||
      key === "initialFirearmsUnstocked" ||
      key === "forceIndustrialCultures" ||
      key === "fireSpiritsEnabled" ||
      key === "gremlinsEnabled" ||
      key === "dangerEnabled" ||
      key === "maxWarDisparityRatioEnabled" ||
      key === "pinNotes"
        ? value === "true"
        : Number.isNaN(+value)
          ? value
          : +value;
    (loadedOptions as Record<PersistedOptionKey, string | number | boolean>)[key] = parsedValue;
  }
  deriveRestoredOptionValues(loadedOptions, stored("initialPolityScope"));
  const latitudeCoordinateVersionKey = "latitudeCoordinateVersion";
  if (localStorage.getItem(latitudeCoordinateVersionKey) !== "1") {
    if (typeof loadedOptions.latitude === "number") {
      // loadedOptions.mapSize (if persisted) was already parsed by the loop above, so use
      // it to reconstruct the legacy latitude span instead of assuming a zero-size map.
      const legacyMapSize = typeof loadedOptions.mapSize === "number" ? loadedOptions.mapSize : undefined;
      const geographicLatitude = convertLegacyLatitudeToGeographic(loadedOptions.latitude, legacyMapSize);
      loadedOptions.latitude = geographicLatitude;
      writeStoredOption("latitude", String(geographicLatitude));
    }
    localStorage.setItem(latitudeCoordinateVersionKey, "1");
  }

  // Each section's store takes its own values. A map value with no request has no store: the next map
  // reads its lock (docs/plan/options-three-sections.md K7), which keeps the value as checked here.
  request.setRequests(pickOptionValues(loadedOptions, GENERATION_REQUEST_KEYS));
  appPreferencesStore.getState().setPreferences(pickOptionValues(loadedOptions, APP_PREFERENCE_KEYS));
  for (const [key, value] of Object.entries(pickOptionValues(loadedOptions, UNREQUESTED_MAP_OPTION_KEYS)))
    keepStoredOptionValue(key, value);

  // Remove stale heightExponent values that are outside the valid slider range (1–5).
  // These can accumulate when the slider defaults incorrectly, causing all land cells to become glacier.
  const storedHeightExp = stored("heightExponent");
  if (storedHeightExp !== null) {
    const exp = +storedHeightExp;
    if (!Number.isFinite(exp) || exp < 1 || exp > 5) removeStoredOption("heightExponent");
  }

  // Race → person-name spheres: always-persisted JSON (not a simple lock string).
  if (stored("racePersonNameSpheres")) {
    try {
      const parsed = JSON.parse(stored("racePersonNameSpheres")!);
      request.setRequest("racePersonNameSpheres", resolveRacePersonNameMapping(parseRacePersonNameMapping(parsed)));
    } catch {
      // keep defaults when storage is corrupt
    }
  }
  if (stored("allowedRaceKeys")) {
    const parsed = parseAllowedRaceKeys(stored("allowedRaceKeys"));
    if (parsed) {
      const known = new Set(parsed);
      const newKeys = (DEFAULT_ALLOWED_RACE_KEYS as readonly string[]).filter(k => !known.has(k));
      const full = newKeys.length ? [...parsed, ...newKeys] : parsed;
      request.setRequest("allowedRaceKeys", full);
      setAllowedCharacterRaceKeys(full);
    }
  }

  if (stored("tooltipSize")) changeTooltipSize(stored("tooltipSize")!);
  if (stored("regions")) changeStatesNumber(stored("regions")!);

  if (stored("uiSize")) changeUiSize(+stored("uiSize")!);
  else changeUiSize(minmax(rn(generationRequestStore.getState().mapWidth / 1280, 1), 1, 2.5));

  const params = new URL(window.location.href).searchParams;
  const width = Number(params.get("width"));
  const height = Number(params.get("height"));
  const hasValidWidth = isValidCanvasDimension(width, MIN_CANVAS_WIDTH);
  const hasValidHeight = isValidCanvasDimension(height, MIN_CANVAS_HEIGHT);
  if (hasValidWidth || hasValidHeight) {
    const { mapWidth, mapHeight } = generationRequestStore.getState();
    request.setRequests({
      mapWidth: hasValidWidth ? width : mapWidth,
      mapHeight: hasValidHeight ? height : mapHeight
    });
  }

  const transparency = stored("transparency") ?? String(DEFAULT_UI_OPTIONS.transparency);
  const themeColor = stored("themeColor") ?? DEFAULT_UI_OPTIONS.themeColor;
  changeDialogsTheme(themeColor, transparency);

  setRendering(appPreferencesStore.getState().shapeRendering);
}

// ─── Rendering ────────────────────────────────────────────────────────────────

function setRendering(value: string): void {
  // viewbox might be undefined if we're in headless mode or before SVG is initialized
  if (!viewContext?.renderMap || !viewContext.viewbox) return;
  const { viewbox, coastline, statesHalo } = viewContext;
  viewbox.attr("shape-rendering", value);

  if (value === "optimizeSpeed") {
    coastline.select("#sea_island").style("filter", "none");
    statesHalo.style("display", "none");
  } else {
    coastline.select("#sea_island").style("filter", null);
    statesHalo.style("display", null);
    if (worldContext.pack.cells && statesHalo.selectAll("*").size() === 0)
      StatesRenderer.render(worldContext, viewContext, appServices);
  }
}

// ─── Era ──────────────────────────────────────────────────────────────────────

function regenerateEra(): void {
  unlock("era");
  const era = `${Names.getBaseShort(P(0.7) ? 1 : rand(worldContext.nameBases.length))} Era`;
  editMapOptions({ options: { era, eraShort: eraShortOf(era) } });
  syncSimulationEraFromOptions();
}

function openTemplateSelectionDialog(): void {
  import("./heightmap-selection").then(m => m.openHeightmapSelection());
}

// ─── Sticked menu ─────────────────────────────────────────────────────────────

export function regeneratePrompt(opts?: { seed?: string }): void {
  if (view.customization) {
    tip(i18n.t("messages.options.newMapCannotGenerated"), false, "error");
    return;
  }
  // A map loaded before the initial generation has no generated-map history.
  // In that case there is no creation timestamp to compare, so proceed with
  // the requested replacement instead of dereferencing an absent entry.
  const latestMap = last(worldContext.mapHistory);
  if (!latestMap) {
    document.dispatchEvent(new CustomEvent("fmg:regenerate-map", { detail: opts }));
    return;
  }

  const workingTime = (Date.now() - latestMap.created) / 60000;
  if (workingTime < 1) {
    document.dispatchEvent(new CustomEvent("fmg:regenerate-map", { detail: opts }));
    return;
  }

  openConfirm(i18n.t("messages.options.sureWantGenerateNew"), {
    title: i18n.t("messages.options.generateNewMap"),
    confirm: i18n.t("messages.options.generate"),
    cancel: i18n.t("common.cancel"),
    onConfirm: () => {
      closeAllDialogs();
      document.dispatchEvent(new CustomEvent("fmg:regenerate-map", { detail: opts }));
    }
  });
}

// ─── Save / export / load panes ───────────────────────────────────────────────

export function showSavePane(): void {
  openDialog("saveMapData");
}

export function copyLinkToClickboard(): void {
  const stateLink = loadMapDialogStore.getState().sharableLinkUrl;
  const domLink = getElementById<HTMLAnchorElement>("sharableLink")?.getAttribute("href") ?? "";
  const link = stateLink || (domLink && domLink !== "#" ? domLink : "");

  if (!link) {
    tip(i18n.t("messages.options.generateSharableDropboxLink"), true, "warn", 3000);
    return;
  }

  navigator.clipboard
    .writeText(link)
    .then(() => tip(i18n.t("messages.options.linkCopiedClipboard"), true, "success", 8000))
    .catch(() => tip(i18n.t("messages.options.failedCopyLink"), true, "error", 3000));
}

export function showExportPane(): void {
  openDialog("exportMapData");
}

export function exportToJson(type: string): void {
  exportToJsonModule(type);
}

export async function showLoadPane(): Promise<void> {
  openDialog("loadMapData");

  const dropbox = Cloud.providers.dropbox;
  if (dropbox.api) {
    loadMapDialogStore.getState().setDropboxLoading();

    const files = await dropbox.list();

    if (!files) {
      loadMapDialogStore.getState().setDropboxNoFiles(i18n.t("messages.options.saveFilesToDropboxFirst"));
      return;
    }

    loadMapDialogStore.getState().setDropboxFiles(files);

    return;
  }

  loadMapDialogStore.getState().setDropboxDisconnected();
}

export async function connectToDropbox(): Promise<void> {
  await Cloud.providers.dropbox.initialize();
  if (Cloud.providers.dropbox.api) showLoadPane();
}

export function loadURL(): void {
  loadMapUrlDialogStore.getState().open({
    onLoad: (url: string) => {
      loadMapFromURL(url, 0);
    }
  });
}

// ─── PNG tiles export ─────────────────────────────────────────────────────────

export function openExportToPngTiles(): void {
  closeDialogs();

  openDialog("exportToPngTilesScreen", {
    width: "23em"
  });
}

export function initOptions(_wc: WorldContext, _vc: Readonly<ViewContext>, _as: AppServices): void {
  // React options listeners
  document.addEventListener("react-map-size-change", mapSizeInputChange);

  document.addEventListener("react-generate-map-with-seed", (e: Event) => {
    const detail = (e as CustomEvent).detail;
    // Update legacy inputs in case other parts of the system read from them
    generationRequestStore.getState().setRequests({ seed: detail.seed });
    generateMapWithSeed();
  });

  document.addEventListener("react-change-ui-size", (e: Event) => {
    changeUiSize((e as CustomEvent).detail.size);
  });

  document.addEventListener("react-restore-theme", restoreDefaultThemeColor);
  document.addEventListener("react-restore-radar-chart-color", restoreDefaultRadarChartColor);

  document.addEventListener("react-change-theme", (e: Event) => {
    const { color, transparency } = (e as CustomEvent).detail;
    changeDialogsTheme(color, transparency);
  });

  document.addEventListener("react-regenerate-era", regenerateEra);

  document.addEventListener("react-change-tooltip-size", (e: Event) => {
    changeTooltipSize(String((e as CustomEvent).detail.size));
  });

  document.addEventListener("react-open-template-selection", openTemplateSelectionDialog);

  document.addEventListener("react-change-emblem-shape", (e: Event) => {
    changeEmblemShape((e as CustomEvent).detail.shape);
  });

  document.addEventListener("react-test-speaker", testSpeaker);

  // The fields below show the map's value and write it (docs/plan/options-sections.md O3). Editing one
  // locks it, and the request follows the lock (options-three-sections.md §6 2., K5c).
  document.addEventListener("react-regenerate-map-name", () => {
    const name = Names.getMapName();
    if (name === undefined) return;
    unlock("mapName");
    editMapOptions({ options: { mapName: name } });
  });

  document.addEventListener("react-change-map-name", (e: Event) => {
    const mapName = String((e as CustomEvent).detail.mapName);
    editMapOptions({ options: { mapName } });
    followLockedRequest("mapName", mapName, true);
  });

  document.addEventListener("react-change-year", (e: Event) => {
    const year = (e as CustomEvent).detail.year;
    editMapOptions({ options: { year } });
    followLockedRequest("year", year, true);
    syncSimulationClockFromOptions();
  });

  document.addEventListener("react-change-era", (e: Event) => {
    const era = String((e as CustomEvent).detail.era ?? "");
    editMapOptions({ options: { era, eraShort: eraShortOf(era) } });
    followLockedRequest("era", era, true);
    syncSimulationClockFromOptions();
  });

  document.addEventListener("react-change-historical-period", (e: Event) => {
    const period = (e as CustomEvent).detail.period as HistoricalPeriod;
    editMapOptions({ options: { historicalPeriod: period } });
    followLockedRequest("historicalPeriod", period, true);
  });

  document.addEventListener("react-change-state-labels-mode", (e: Event) => {
    const mode = (e as CustomEvent).detail.mode as "auto" | "short" | "full";
    editMapOptions({ options: { stateLabelsMode: mode } });
    followLockedRequest("stateLabelsMode", mode, true);
  });

  document.addEventListener("react-change-cultures-set", () => {
    const culturesSetMaxMap: Record<string, number> = {
      world: 33,
      european: 16,
      oriental: 13,
      english: 10,
      antique: 17,
      highFantasy: 19,
      darkFantasy: 36,
      random: 100
    };
    const { culturesSet, cultures } = generationRequestStore.getState();
    const max = culturesSetMaxMap[culturesSet] ?? 100;
    if (cultures > max) generationRequestStore.getState().setRequest("cultures", max);
    // Apply frontier oikoumene + fantasy threat mood for High/Dark Fantasy.
    changeCultureSet();
  });

  document.addEventListener("react-restore-default-zoom-extent", restoreDefaultZoomExtent);

  document.addEventListener("react-change-zoom-extent", (e: Event) => {
    changeZoomExtent(String((e as CustomEvent<{ value: string }>).detail.value));
  });

  document.addEventListener("react-set-translate-extent", (e: Event) => {
    const { on } = (e as CustomEvent<{ on: boolean }>).detail;
    const { graphWidth, graphHeight } = worldContext;
    if (on) {
      view.zoom.translateExtent([
        [-graphWidth / 2, -graphHeight / 2],
        [graphWidth * 1.5, graphHeight * 1.5]
      ]);
    } else {
      view.zoom.translateExtent([
        [0, 0],
        [graphWidth, graphHeight]
      ]);
    }
  });

  document.addEventListener("react-change-shape-rendering", (e: Event) => {
    const { value } = (e as CustomEvent<{ value: string }>).detail;
    appPreferencesStore.getState().setPreference("shapeRendering", value as AppPreferences["shapeRendering"]);
    setRendering(value);
  });

  document.addEventListener("react-change-population-rendering-mode", () => {
    if (layerIsOn("togglePopulation")) {
      import("@/renderers").then(({ PopulationRenderer }) => {
        PopulationRenderer.render(worldContext, viewContext, appServices);
      });
      // WebGL hybrid always uses the cell-heatmap projection; rebuild when style mode changes.
      import("./layers").then(({ scheduleWebglUpdate }) => scheduleWebglUpdate());
    }
  });

  document.addEventListener("react-change-population-color-scale", () => {
    if (!layerIsOn("togglePopulation")) return;
    import("@/renderers").then(({ PopulationRenderer }) => {
      PopulationRenderer.render(worldContext, viewContext, appServices);
    });
    import("./layers").then(({ scheduleWebglUpdate }) => scheduleWebglUpdate());
  });

  document.addEventListener("react-change-heightmap-rendering-mode", () => {
    // This choice applies only to the legacy SVG renderer. Hybrid mode keeps its deck.gl terrain path.
    if (viewContext.renderMode !== "svg" || !layerIsOn("toggleHeight")) return;
    import("@/renderers").then(({ HeightmapRenderer }) => {
      HeightmapRenderer.render(worldContext, viewContext, appServices);
    });
  });

  document.addEventListener("react-change-danger-rendering-mode", () => {
    if (layerIsOn("toggleDanger")) {
      import("@/renderers").then(({ DangerRenderer }) => {
        DangerRenderer.render(worldContext, viewContext, appServices);
      });
      // Hybrid mode hides #danger SVG; refresh the deck.gl cell layer too.
      void import("./layers").then(({ scheduleWebglUpdate }) => scheduleWebglUpdate());
    }
  });

  // Enclosure calculation mode: rebuild pack.cells.enclosure (harbor/mooring calmness) from the
  // currently generated map so the Enclosure layer and any consumer reading it (e.g. sheltered-
  // water river navigation) update without a full regenerate.
  document.addEventListener("react-change-enclosure-calculation", () => {
    if (!worldContext.pack?.cells?.i?.length) return;
    void import("@/generators/features").then(({ Features }) => {
      Features.recalculateEnclosure();
      if (layerIsOn("toggleEnclosure")) {
        void import("@/renderers").then(({ EnclosureRenderer }) => {
          EnclosureRenderer.render(worldContext, viewContext, appServices);
        });
      }
      void import("./layers").then(({ scheduleWebglUpdate }) => scheduleWebglUpdate());
    });
  });

  // Ocean current rendering mode: purely a WebGL visualization choice (direction lines vs.
  // intensity-shaded cells) over already-computed grid.cells.currentAngle/currentSpeed — no data
  // recompute needed, just a redraw. toggleOceanCurrents is WebGL-only (no SVG path), so this only
  // needs to nudge the deck.gl canvas.
  document.addEventListener("react-change-ocean-current-render-mode", () => {
    if (!layerIsOn("toggleOceanCurrents")) return;
    void import("./layers").then(({ scheduleWebglUpdate }) => scheduleWebglUpdate());
  });

  document.addEventListener("react-change-combat-deaths-rendering-mode", () => {
    if (layerIsOn("toggleCombatDeaths")) {
      import("@/renderers").then(({ CombatDeathsRenderer }) => {
        CombatDeathsRenderer.render(worldContext, viewContext, appServices);
      });
    }
  });

  document.addEventListener("react-open-world-configurator", editWorld);
  document.addEventListener("react-cleanup-data", () => {
    void cleanupData();
  });

  // Note: For other sliders (points, cultures, etc.), their changes are applied on map generation.
  // If immediate change is needed, add specific react- events for them and call the corresponding functions
  // like changeCellsDensity(), changeStatesNumber(), etc.

  // View mode / 3D handled via React
}

export {
  changeCultureSet,
  changeZoomExtent,
  restoreDefaultCanvasSize,
  restoreDefaultZoomExtent,
  testSpeaker,
  toggleTranslateExtent
};

document.addEventListener("fmg:show-export-pane", () => showExportPane());
