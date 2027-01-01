import { riverSettings } from "@/city-editor/generators/site/siteConfig";
import { chosenSettlementGroup } from "@/city-editor/generators/vector/generation/castleChoice";
import {
  isJapaneseSettlement,
  resolveVectorSettlementGroup,
  usesCompoundEngine,
  vectorSettlementWallLess
} from "@/city-editor/generators/vector/generation/settlementGroup";
import { isJapaneseTown, isVillageFabric, plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import type { housingFields } from "./housingFields";
import { isOnNaturalGround } from "./naturalGround";
import { type SettingControl, settingText as text } from "./settingFields";

import type { approachFields, featureFields, periodAndGroupFields, siteFields } from "./siteFields";
import type { terrainModeFields } from "./terrainModeFields";
import type { townFields } from "./townFields";
import { WALL_HINTS, WALL_SETTINGS } from "./wallSettings";

/** Castle settings a fort on natural ground does not read. */
const NATURAL_FORT_UNUSED = new Set(["castleSiteTerrain", "castleGround", "castleGroundRise"]);
/** The features a compound's own engine never lays (docs/plan/ce-meshless-burg-group-generation.md §4.0 (4)). */
const COMPOUND_UNUSED = new Set(["plaza", "temple", "shanty"]);

/** The features a Japanese plot pattern lays none of (docs/plan/ce-meshless-japanese-plot-patterns.md J5). */
const JAPAN_UNUSED = new Set(["plaza", "temple"]);

/** The controls whose use depends on other settings. */
export type SettingControls = ReturnType<typeof periodAndGroupFields> &
  ReturnType<typeof siteFields> &
  ReturnType<typeof terrainModeFields> &
  ReturnType<typeof approachFields> &
  ReturnType<typeof featureFields> &
  ReturnType<typeof townFields> &
  ReturnType<typeof housingFields> & { castleControls: SettingControl[] };

/** What decides which settings are read. */
function siteState(settings: GenerationSettings) {
  // The settlement group as generated (plan §4.3 (2)): a fort chosen is its castle whatever the citadel flag.
  const fort = chosenSettlementGroup(settings) === "fort",
    burg = settings.descriptor?.burg;
  return {
    settings,
    /** An FMG city keeps the map's own site. */
    fixedSite: !!settings.descriptor,
    isTerrainMode: settings.mode === "terrain",
    group: resolveVectorSettlementGroup(settings),
    fort,
    naturalFort: isOnNaturalGround(settings),
    /** The castle settings are read for a town with its citadel (an FMG city's by its burg's flag), and for a fort. */
    citadel: fort || (burg ? !!burg.citadel : settings.config.features.citadel === true),
    riverCount: riverSettings(settings.config).length
  };
}
type SiteState = ReturnType<typeof siteState>;

const setHidden = (control: SettingControl, hidden: boolean) => {
  control.element.parentElement!.hidden = hidden;
};
const setUnused = (element: HTMLInputElement | HTMLSelectElement, reason: string) => {
  element.disabled = true;
  element.title = reason;
};

/** The settings of the site: an FMG city's are the map's. */
function updateSite(ui: SettingControls, { settings, fixedSite, riverCount }: SiteState): void {
  const fixed = [
    ui.coast,
    ...ui.rivers,
    ui.elevation,
    ui.landform,
    ui.reliefControl,
    ui.bearingsControl,
    ...ui.featureControls,
    ui.port,
    ui.biome
  ];
  for (const { element } of fixed) element.disabled = fixedSite;
  // A river's form is chosen once the river is.
  ui.rivers[1].element.disabled ||= riverCount < 1;
  ui.rivers[3].element.disabled ||= riverCount < 2;
  // A port toggle is set on a water the site has; one kept from before a water was removed stays as chosen.
  ui.portCoast.element.disabled = settings.config.coast === "none";
  for (const [i, { element }] of ui.portRivers.entries()) element.disabled = riverCount <= i;
}

/** The ground of a fort, and the rise its castle was last built with. */
function updateFortGround(ui: SettingControls, state: SiteState, doc: VectorCityDocument): void {
  const { settings, fixedSite, isTerrainMode, naturalFort } = state,
    isFortGroup = state.group === "fort";
  ui.fortTerrainControl.element.disabled = isTerrainMode || !isFortGroup;
  ui.fortTerrainControl.element.title = text(isFortGroup ? "fortTerrainHint" : "fortTerrainOnlyForFort");
  ui.reliefControl.element.disabled =
    !isTerrainMode && !naturalFort && (fixedSite || (settings.elevationPreset ?? "flat") === "flat");
  ui.fortReliefControl.element.disabled = !naturalFort || fixedSite;
  ui.fortReliefControl.element.title = !isFortGroup
    ? text("fortTerrainOnlyForFort")
    : text(naturalFort && fixedSite ? "fortReliefFromMap" : "fortReliefHint");
  const built = naturalFort ? doc.context.fortStronghold : undefined;
  ui.reliefNote.hidden = !built;
  ui.reliefNote.textContent = !built
    ? ""
    : built.askedRiseMeters !== undefined
      ? editorText("cityEditor.vector.settings.fortReliefRiseCapped", {
          value0: Math.round(built.castleRiseMeters),
          value1: Math.round(built.askedRiseMeters)
        })
      : editorText("cityEditor.vector.settings.fortReliefRise", { value0: Math.round(built.castleRiseMeters) });
}

function updateCastle(ui: SettingControls, { fort, naturalFort, citadel }: SiteState): void {
  for (const { element } of ui.castleControls) {
    // Natural ground is taken as it lies: no landform or platform is raised for the castle.
    const unused = naturalFort && NATURAL_FORT_UNUSED.has(element.dataset.citySetting ?? "");
    element.disabled = !citadel || unused;
    element.title = unused ? text("naturalFortUnused") : "";
  }
  const citadelControl = ui.featureControls[1].element;
  citadelControl.disabled ||= fort;
  citadelControl.title = fort ? text("fortCastle") : "";
}

/** The controls of the wall settings and of the features some settlements never have. */
function updateWallsAndFeatures(roots: readonly HTMLElement[], { settings, fixedSite, group }: SiteState): void {
  // A roadside village, a fort and a group without a town wall are unwalled whatever their wall settings
  // (ce-meshless-roadside-burgage-village.md §4.3, plan §4.3 (2)).
  const village = isVillageFabric(settings.plotFabric),
    japan = plotRegionOf(settings.plotFabric) === "japan",
    wallLess = vectorSettlementWallLess(settings),
    // A compound's own engine lays no plaza, parish church or shanty (plan §4.0 (4)).
    compound = usesCompoundEngine(group);
  for (const [key, element] of settingElements(roots)) {
    if (WALL_SETTINGS.has(key)) {
      element.disabled = fixedSite && key === "walls";
      element.title = WALL_HINTS[key] ? text(WALL_HINTS[key]) : "";
      if (wallLess)
        setUnused(
          element,
          text(village ? "villageUnwalled" : isJapaneseSettlement(settings) ? "japanUnwalled" : "groupUnwalled")
        );
    } else if (key === "sogamae") {
      element.title = text("sogamaeHint");
      if (!isJapaneseTown(settings.plotFabric) || compound) setUnused(element, text("sogamaeUnused"));
    } else if (COMPOUND_UNUSED.has(key)) {
      element.title = "";
      if (compound) setUnused(element, text("compoundUnused"));
      else if (japan && JAPAN_UNUSED.has(key)) setUnused(element, text("japanUnused"));
    }
  }
}

function settingElements(roots: readonly HTMLElement[]): [string, HTMLInputElement | HTMLSelectElement][] {
  return roots.flatMap(root =>
    [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-city-setting]")].map(
      (element): [string, HTMLInputElement | HTMLSelectElement] => [element.dataset.citySetting ?? "", element]
    )
  );
}

/** Shows the settings of the mode, Terrain or Settlement (§6.2), and turns off what Terrain mode does not read. */
function updateMode(ui: SettingControls, { fixedSite, isTerrainMode }: SiteState, roots: readonly HTMLElement[]): void {
  setHidden(ui.port, isTerrainMode || !fixedSite);
  setHidden(ui.commerce, isTerrainMode || !fixedSite);
  for (const control of [ui.portCoast, ...ui.portRivers]) setHidden(control, isTerrainMode || fixedSite);
  for (const control of ui.terrainModeControls) {
    const { element } = control;
    setHidden(control, !isTerrainMode);
    if (!isTerrainMode) setUnused(element, text("terrainOnlyMode"));
  }
  const siteOnly = [
    ui.coast,
    ...ui.rivers,
    ui.elevation,
    ui.landform,
    ui.fortTerrainControl,
    ui.fortReliefControl,
    ui.bearingsControl
  ];
  for (const control of siteOnly) setHidden(control, isTerrainMode);
  if (!isTerrainMode) return;
  const settlementOnly = [
    ...siteOnly,
    ui.periodControl,
    ui.burialControl,
    ui.buildingPatternControl,
    ui.cultureControl,
    ui.housingClimateControl,
    ui.housingWallsControl,
    ui.buildingHeightsControl,
    ui.commerce,
    ui.port,
    ui.portCoast,
    ...ui.portRivers,
    ...ui.featureControls,
    ...ui.castleControls
  ].map(control => control.element);
  const walls = settingElements(roots)
    .filter(([key]) => WALL_SETTINGS.has(key))
    .map(([, element]) => element);
  for (const element of [...settlementOnly, ...walls, ...ui.limits.querySelectorAll("input")])
    setUnused(element, text("terrainModeUnused"));
}

type HintedElement = HTMLInputElement | HTMLSelectElement;

/** The controls of the panel with the hint each was made with, read before any of them is turned off. */
export function settingHints(ui: SettingControls, roots: readonly HTMLElement[]): ReadonlyMap<HintedElement, string> {
  const elements = [
    ...settingElements(roots).map(([, element]) => element),
    ...ui.limits.querySelectorAll<HTMLInputElement>("input")
  ];
  return new Map(elements.map(element => [element, element.title]));
}

/** Makes every control usable again, with its own hint: what limits one now is set anew after this. */
function resetControls(hints: ReadonlyMap<HintedElement, string>): void {
  for (const [element, hint] of hints) {
    element.disabled = false;
    element.title = hint;
  }
}

/** Turns on the controls the settlement, its site and the mode read, and says why the others are off. */
export function updateSettingAvailability(
  ui: SettingControls,
  settings: GenerationSettings,
  doc: VectorCityDocument,
  roots: readonly HTMLElement[],
  hints: ReadonlyMap<HintedElement, string>
): void {
  const state = siteState(settings);
  resetControls(hints);
  updateSite(ui, state);
  updateFortGround(ui, state, doc);
  updateCastle(ui, state);
  updateWallsAndFeatures(roots, state);
  // Last: Terrain mode overrides what the settlement allows.
  updateMode(ui, state, roots);
  ui.settlementGroup.element.title =
    settings.settlementGroup === undefined
      ? editorText("cityEditor.vector.generation.settlementGroupResolved" as EditorMessageKey, {
          value0: editorText(`cityEditor.vector.generation.settlementGroupOptions.${state.group}` as EditorMessageKey)
        })
      : "";
}
