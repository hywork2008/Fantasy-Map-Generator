import { worldContext } from "@/context/worldContext";
import { mapExtentFromCoordinates } from "@/data/earthConfig";
import { BUILTIN_SIMULATION_EXTENSIONS } from "@/extensions/simulation";
import { Names } from "@/generators/names-generator";
import i18n from "@/i18n";
import { appendOceanPathsToSaveSVG } from "@/renderers/ocean-layers";
import { presentationData } from "@/runtime/presentationData";
import { ChunkedWorldCodecAdapter } from "@/runtime/worldArchive";
import { worldRuntime } from "@/runtime/worldRuntime";
import { updateAllBurgWaterAccess } from "@/services/burgWaterAccess";
import { tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { getSimulationHost } from "@/simulation/host";
import { mapName, mapSetting } from "@/simulation/mapOptions";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import { generationRequestStore } from "@/state/generationRequestStore";
import { rulers } from "@/store/editorState";
import { generationProgressStore } from "@/store/generationProgressState";
import { useMapReadyTaskState } from "@/store/mapReadyTaskState";
import { useTimeSimulationState } from "@/store/timeSimulationState";
import { closeDialogs, openConfirm } from "@/ui/dialogs/dialogService";
import { createObjectURL, link, parseError, ra, revokeObjectURL, rn } from "@/utils";
import { ERROR } from "@/utils/debug";
import { VERSION } from "@/versioning";
import { Cloud } from "./cloud";
import { getUsedFonts } from "./export";
import { getFileName } from "./fileTransfer";
import { ldb } from "./ldb";
import { saveMapToServer } from "./mapServer";
import { publishToSimServer } from "./simServer";

// ─── Map serialization ────────────────────────────────────────────────────────

export async function prepareMapData(): Promise<string> {
  // Legacy `.map` export remains available for compatibility. Full-fidelity
  // saves use prepareWorldArchive below and never switch the render mode.
  return prepareMapDataFromSvg();
}

const worldArchiveCodec = new ChunkedWorldCodecAdapter(VERSION);

/**
 * Economy's `goods`/`markets`/`deals`/... no longer augment PackedGraph's type (see
 * src/extensions/economy/types.ts) — they live in simulation.extensions.economy and are
 * only mirrored onto `pack` at runtime via extensionStateSlices.ts's compatibility
 * projection. The legacy `.map` positional slot format (deferred to a later phase, see
 * docs/plan/unite-data-and-map.md §11 Phase 6) still reads/writes them straight off `pack`,
 * so read them structurally here instead of importing Economy.
 */
function getLegacyEconomyPackFields(pack: unknown): {
  goods: unknown[];
  markets: unknown[];
  deals: unknown[];
  strategicProcurementOrders: unknown[];
  strategicGoodsPolicies: unknown[];
  nextStrategicProcurementOrderId: number;
  strategicLaborMarkets: unknown[];
  mineralGeologicalProvinces: unknown[];
  mineralDistricts: unknown[];
  mineralDeposits: unknown[];
  mineOperations: unknown[];
  smelterOperations: unknown[];
  mintLedgers: unknown[];
  militaryResourceLedgers: unknown[];
  tradeSecurityLedgers: unknown[];
  cellsGood: Uint16Array;
  cellsMarket: Uint16Array;
} {
  const record = pack as Record<string, unknown>;
  const cells = record.cells as Record<string, unknown> | undefined;
  const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const uint16 = (value: unknown): Uint16Array => (value instanceof Uint16Array ? value : new Uint16Array(0));
  return {
    goods: array(record.goods),
    markets: array(record.markets),
    deals: array(record.deals),
    strategicProcurementOrders: array(record.strategicProcurementOrders),
    strategicGoodsPolicies: array(record.strategicGoodsPolicies),
    nextStrategicProcurementOrderId:
      typeof record.nextStrategicProcurementOrderId === "number" ? record.nextStrategicProcurementOrderId : 0,
    strategicLaborMarkets: array(record.strategicLaborMarkets),
    mineralGeologicalProvinces: array(record.mineralGeologicalProvinces),
    mineralDistricts: array(record.mineralDistricts),
    mineralDeposits: array(record.mineralDeposits),
    mineOperations: array(record.mineOperations),
    smelterOperations: array(record.smelterOperations),
    mintLedgers: array(record.mintLedgers),
    militaryResourceLedgers: array(record.militaryResourceLedgers),
    tradeSecurityLedgers: array(record.tradeSecurityLedgers),
    cellsGood: uint16(cells?.good),
    cellsMarket: uint16(cells?.market)
  };
}

/** Captures the DOM-free canonical snapshot used by `.fmg` saves and autosaves. */
export async function prepareWorldArchive(): Promise<Blob> {
  updateAllBurgWaterAccess(worldContext.pack);
  // Generation and the Options field write the name to the map; an older map that never had one
  // takes the field's value once, as every save did before (docs/plan/options-sections.md O3).
  worldContext.options.mapName ||= generationRequestStore.getState().mapName;
  return worldArchiveCodec.encode(await worldRuntime.captureArchiveDocument());
}

function prepareMapDataFromSvg(): string {
  const date = new Date();
  const dateString = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  const license = "File can be loaded in azgaar.github.io/Fantasy-Map-Generator";
  const params = [
    VERSION,
    license,
    dateString,
    worldContext.seed,
    worldContext.graphWidth,
    worldContext.graphHeight,
    worldContext.mapId
  ].join("|");
  const request = generationRequestStore.getState();
  const preferences = appPreferencesStore.getState();
  // The map's own extent, not the next generation's request: a loaded map no longer copies its
  // extent into the request (docs/plan/options-sections.md O4). `growthRate` has no map value yet,
  // so the request stands in. The label switches are this browser's, the style preset the map's
  // (options-three-sections.md §6 7.).
  const extent = mapExtentFromCoordinates(worldContext.mapCoordinates) ?? request;
  const settings = [
    mapSetting("distanceUnit"),
    worldContext.distanceScale,
    mapSetting("areaUnit"),
    mapSetting("heightUnit"),
    mapSetting("heightExponent"),
    mapSetting("temperatureScale"),
    "", // previously used for barSize.value
    "", // previously used for barLabel.value
    "", // previously used for barBackColor.value
    "", // previously used for barBackColor.value
    "", // previously used for barPosX.value
    "", // previously used for barPosY.value
    worldContext.populationRate,
    worldContext.urbanization,
    extent.mapSize,
    extent.latitude,
    "", // previously used for temperatureEquatorOutput.value
    "", // previously used for tempNorthOutput.value
    mapSetting("prec"),
    JSON.stringify(worldContext.options),
    mapName(),
    +preferences.hideLabels,
    presentationData.stylePreset,
    +preferences.rescaleLabels,
    worldContext.urbanDensity,
    extent.longitude,
    request.growthRate,
    "geographic-latitude-v1"
  ].join("|");
  const coords = JSON.stringify(worldContext.mapCoordinates);
  const biomes = [
    worldContext.biomesData.color,
    worldContext.biomesData.habitability,
    worldContext.biomesData.name
  ].join("|");
  const notesData = JSON.stringify(worldContext.notes);
  const rulersString = rulers.toString();
  const fonts = JSON.stringify(getUsedFonts(view.svg.node()!));

  // clone SVG and reset transform to defaults
  const cloneEl = document.getElementById("map")!.cloneNode(true) as SVGSVGElement;
  cloneEl.setAttribute("width", String(worldContext.graphWidth));
  cloneEl.setAttribute("height", String(worldContext.graphHeight));
  cloneEl.querySelector("#viewbox")!.removeAttribute("transform");
  cloneEl.querySelector("#ruler")!.innerHTML = "";

  // Remove zoom/viewport culling classes so the serialized SVG has all elements visible
  // CSSでhiddenクラスを設定していないので無意味。style="display:none"があれば、Inkscape等で要素が非表示になる。
  cloneEl.querySelectorAll(".hidden").forEach(el => {
    el.classList.remove("hidden");
  });

  // Inject required icon definitions into the cloned SVG so extracted SVGs are self-contained
  const cloneDefs = cloneEl.querySelector("defs");
  const svgDefs = document.getElementById("defElements");
  if (cloneDefs && svgDefs) {
    if (cloneEl.getElementById("burgIcons")) {
      const groups = cloneEl.getElementById("burgIcons")!.querySelectorAll("g");
      for (const group of Array.from(groups)) {
        const icon = svgDefs.querySelector((group as SVGGElement).dataset.icon ?? "");
        if (icon && !cloneDefs.querySelector(`#${icon.id}`)) {
          const clonedIcon = icon.cloneNode(true) as Element;
          clonedIcon.setAttribute("width", "1");
          clonedIcon.setAttribute("height", "1");
          cloneDefs.appendChild(clonedIcon);
        }
      }
    }
    if (cloneEl.getElementById("anchors")) {
      const anchor = svgDefs.querySelector("#icon-anchor");
      if (anchor && !cloneDefs.querySelector("#icon-anchor")) {
        const clonedAnchor = anchor.cloneNode(true) as Element;
        clonedAnchor.setAttribute("width", "1");
        clonedAnchor.setAttribute("height", "1");
        cloneDefs.appendChild(clonedAnchor);
      }
    }
  }

  appendOceanPathsToSaveSVG(cloneEl.querySelector("#oceanLayers"));

  cloneEl.querySelectorAll("#routes > #roads path, #routes > #trails path, #routes > #searoutes path").forEach(path => {
    path.setAttribute("fill", "none");
  });
  cloneEl.querySelectorAll("#borders > #stateBorders path, #borders > #provinceBorders path").forEach(path => {
    path.setAttribute("fill", "none");
  });

  const serializedSVG = new XMLSerializer().serializeToString(cloneEl);

  const { spacing, cellsX, cellsY, boundary, points, features, cellsDesired } = worldContext.grid;
  const gridGeneral = JSON.stringify({ spacing, cellsX, cellsY, boundary, points, features, cellsDesired });
  const packFeatures = JSON.stringify(worldContext.pack.features);
  const cultures = JSON.stringify(worldContext.pack.cultures);
  const races = JSON.stringify(worldContext.pack.races ?? []);
  const states = JSON.stringify(worldContext.pack.states);
  updateAllBurgWaterAccess(worldContext.pack);
  const burgs = JSON.stringify(worldContext.pack.burgs);
  const religions = JSON.stringify(worldContext.pack.religions);
  const provinces = JSON.stringify(worldContext.pack.provinces);
  const rivers = JSON.stringify(worldContext.pack.rivers);
  const markers = JSON.stringify(worldContext.pack.markers);
  const frontierForts = JSON.stringify(worldContext.pack.frontierForts ?? []);
  const cellRoutes = JSON.stringify(worldContext.pack.cells.routes);
  const routes = JSON.stringify(worldContext.pack.routes);
  const zones = JSON.stringify(worldContext.pack.zones);
  const ice = JSON.stringify(worldContext.pack.ice);
  const legacyEconomy = getLegacyEconomyPackFields(worldContext.pack);
  const goods = JSON.stringify(legacyEconomy.goods);
  const markets = JSON.stringify(legacyEconomy.markets);
  const deals = JSON.stringify(legacyEconomy.deals);
  const characters = JSON.stringify(worldContext.pack.characters ?? []);
  // Extension-owned strategic economy state is kept in one trailing slot so older
  // map files remain readable without changing the host's established indices.
  const strategicEconomy = JSON.stringify({
    strategicProcurementOrders: legacyEconomy.strategicProcurementOrders,
    strategicGoodsPolicies: legacyEconomy.strategicGoodsPolicies,
    nextStrategicProcurementOrderId: legacyEconomy.nextStrategicProcurementOrderId,
    strategicLaborMarkets: legacyEconomy.strategicLaborMarkets
  });
  // [55] is optional for backwards-compatible legacy maps. Full `.fmg`
  // archives retain this state in simulation.extensions.economy instead.
  const mineralResources = JSON.stringify({
    mineralGeologicalProvinces: legacyEconomy.mineralGeologicalProvinces,
    mineralDistricts: legacyEconomy.mineralDistricts,
    mineralDeposits: legacyEconomy.mineralDeposits,
    mineOperations: legacyEconomy.mineOperations,
    smelterOperations: legacyEconomy.smelterOperations,
    mintLedgers: legacyEconomy.mintLedgers,
    militaryResourceLedgers: legacyEconomy.militaryResourceLedgers,
    tradeSecurityLedgers: legacyEconomy.tradeSecurityLedgers
  });

  // [58] Underground realm state (docs/plan/underground-realm-and-supernatural-areas.md §2, §9-2).
  // Absent/empty on non-Fantasy maps and legacy saves. `domain.cells` is intentionally omitted —
  // it is fully reconstructable from `domainByCell`, so it is not duplicated in the save.
  const undergroundRealm = JSON.stringify({
    domains: (worldContext.pack.subterraneanDomains ?? []).map(domain => ({
      i: domain.i,
      kind: domain.kind,
      name: domain.name,
      raceId: domain.raceId,
      entrances: domain.entrances,
      depth: domain.depth,
      voidVolume: rn(domain.voidVolume, 2)
    })),
    voidFraction: Array.from(worldContext.pack.cells.subterraneanVoid ?? []).map(v => rn(v, 3)),
    reach: worldContext.pack.cells.subterraneanReach
      ? Array.from(worldContext.pack.cells.subterraneanReach).join(",")
      : "",
    domainByCell: worldContext.pack.cells.subterraneanDomain
      ? Array.from(worldContext.pack.cells.subterraneanDomain).join(",")
      : "",
    capacity: Array.from(worldContext.pack.cells.subterraneanCapacity ?? []).map(v => rn(v, 4))
  });

  // store name array only if not the same as default
  const defaultNB = Names.getNameBases();
  const namesData = worldContext.nameBases
    .map((b, i) => {
      const names = defaultNB[i] && defaultNB[i].b === b.b ? "" : b.b;
      return `${b.name}|${b.min}|${b.max}|${b.d}|${b.m}|${names}`;
    })
    .join("/");

  // round population to save space
  const pop = Array.from(worldContext.pack.cells.pop).map(p => rn(p, 4));
  const capacity = Array.from(worldContext.pack.cells.capacity ?? []).map(p => rn(p, 4));
  const demoChildren = Array.from(worldContext.pack.cells.children ?? []).map(p => rn(p, 4));
  const demoMaleAdults = Array.from(worldContext.pack.cells.maleAdults ?? []).map(p => rn(p, 4));
  const demoFemaleAdults = Array.from(worldContext.pack.cells.femaleAdults ?? []).map(p => rn(p, 4));
  const demoElders = Array.from(worldContext.pack.cells.elders ?? []).map(p => rn(p, 4));

  const mapData = [
    params,
    settings,
    coords,
    biomes,
    notesData,
    serializedSVG,
    gridGeneral,
    worldContext.grid.cells.h,
    worldContext.grid.cells.prec,
    worldContext.grid.cells.f,
    worldContext.grid.cells.t,
    worldContext.grid.cells.temp,
    packFeatures,
    cultures,
    states,
    burgs,
    worldContext.pack.cells.biomeCode,
    worldContext.pack.cells.burg,
    worldContext.pack.cells.conf,
    worldContext.pack.cells.culture,
    worldContext.pack.cells.fl,
    pop,
    worldContext.pack.cells.r,
    [], // deprecated pack.cells.road
    worldContext.pack.cells.s,
    worldContext.pack.cells.state,
    worldContext.pack.cells.religion,
    worldContext.pack.cells.province,
    [], // deprecated pack.cells.crossroad
    religions,
    provinces,
    namesData,
    rivers,
    rulersString,
    fonts,
    markers,
    cellRoutes,
    routes,
    zones,
    ice,
    legacyEconomy.cellsGood, // [40] cells.good
    goods, // [41] goods
    markets, // [42] markets
    deals, // [43] deals
    legacyEconomy.cellsMarket, // [44] cells.market
    characters, // [45] characters
    capacity, // [46] cells.capacity
    demoChildren, // [47] cells.children
    demoMaleAdults, // [48] cells.maleAdults
    demoFemaleAdults, // [49] cells.femaleAdults
    demoElders, // [50] cells.elders
    frontierForts, // [51] pack.frontierForts
    strategicEconomy, // [52] economy strategic procurement and labor cohorts
    worldContext.pack.cells.coastalHabitat ? Array.from(worldContext.pack.cells.coastalHabitat).join(",") : "", // [53] coastal habitat codes
    worldContext.pack.cells.nearshoreHabitat ? Array.from(worldContext.pack.cells.nearshoreHabitat).join(",") : "", // [54] nearshore habitat codes
    mineralResources, // [55] Economy mineral-resource state
    races, // [56] pack.races (species table; optional on legacy maps)
    JSON.stringify(worldContext.pack.lavaFlows ?? []), // [57] pack.lavaFlows (optional on legacy maps)
    undergroundRealm, // [58] underground realm state (optional on legacy/non-Fantasy maps)
    JSON.stringify(worldContext.pack.languageWorld ?? null), // [59] world languages
    JSON.stringify(worldContext.pack.prunedRoutes ?? []), // [60] routes removed by generation (debug record)
    worldContext.grid.cells.precHalf ? Array.from(worldContext.grid.cells.precHalf).join(",") : "" // [61] grid.cells.precHalf
  ].join("\r\n");

  return mapData;
}

// ─── Save targets ─────────────────────────────────────────────────────────────

export async function saveToStorage(archive: Blob, showTip = false): Promise<void> {
  await ldb.set("lastMap", archive);
  if (showTip) tip(i18n.t("messages.save.mapSavedBrowserStorage"), false, "success");
}

export function saveToMachine(archive: Blob, filename: string): void {
  const URL = createObjectURL(archive);
  const a = document.createElement("a");
  a.download = filename;
  a.href = URL;
  a.click();
  tip(i18n.t("messages.save.mapSavedDownloadsFolder"), true, "success", 8000);
  revokeObjectURL(URL, 5000);
}

async function saveToMapServer(archive: Blob): Promise<void> {
  const result = await saveMapToServer(archive);
  if (result.ok) return tip(i18n.t("messages.save.mapSavedMapServer"), true, "success", 8000);
  if (result.status === 409) return tip(i18n.t("messages.save.serverMapWasChanged"), true, "error", 10000);
  throw new Error(result.message);
}

async function publishToSimulationServer(archive: Blob): Promise<void> {
  const host = getSimulationHost();
  const extensions = BUILTIN_SIMULATION_EXTENSIONS.map(ext => ext.id).filter(id => host.enablement.isEnabled(id));
  const channel = await publishToSimServer(archive, mapName() || "FMG map", extensions);
  openConfirm(i18n.t("messages.save.publishedChannelServerHolds", { id: channel.id, api: channel.api }), {
    title: i18n.t("messages.save.publishedSimulationServer"),
    confirm: i18n.t("messages.save.copyApiUrl"),
    cancel: i18n.t("common.close"),
    onConfirm: () => void navigator.clipboard?.writeText(channel.api)
  });
}

async function saveToDropbox(archive: Blob, filename: string): Promise<void> {
  await Cloud.providers.dropbox.save(filename, archive);
  tip(i18n.t("messages.save.mapSavedYourDropbox"), true, "success", 8000);
}

// ─── Main save entry point ────────────────────────────────────────────────────

export async function saveMap(method: string): Promise<void> {
  if (useMapReadyTaskState.getState().isRunning)
    return tip(i18n.t("messages.save.mapStillPreparingExtension"), false, "warning" as never);
  if (view.customization) return tip(i18n.t("messages.save.mapCannotSavedEdit"), false, "error");
  closeDialogs("#alert");

  try {
    const archive = await prepareWorldArchive();
    const filename = `${getFileName(undefined, "_")}.fmg`;

    if (method === "storage") await saveToStorage(archive, true);
    if (method === "machine") saveToMachine(archive, filename);
    if (method === "dropbox") await saveToDropbox(archive, filename);
    if (method === "server") await saveToMapServer(archive);
    if (method === "simServer") await publishToSimulationServer(archive);
  } catch (error) {
    ERROR && console.error(error);
    openConfirm(
      i18n.t("messages.save.errorOccurredWhileSaving", {
        link: link("https://github.com/Azgaar/Fantasy-Map-Generator/issues", "GitHub"),
        parseError: parseError(error)
      }),
      {
        title: i18n.t("messages.save.savingError"),
        confirm: i18n.t("messages.save.retry"),
        cancel: i18n.t("common.close"),
        onConfirm: () => saveMap(method)
      }
    );
  }
}

// ─── Autosave ─────────────────────────────────────────────────────────────────

export async function initiateAutosave(): Promise<void> {
  const MINUTE = 60000;
  let lastSavedAt = Date.now();

  async function autosave() {
    const timeoutMinutes = appPreferencesStore.getState().autosaveInterval;
    if (!timeoutMinutes) return;
    if (generationProgressStore.getState().isOpen) return;
    if (useMapReadyTaskState.getState().isRunning) return;
    if (useTimeSimulationState.getState().isRunning) return;

    const diffInMinutes = (Date.now() - lastSavedAt) / MINUTE;
    if (diffInMinutes < timeoutMinutes) return;
    if (view.customization) return tip(i18n.t("messages.save.autosaveMapCannotSaved"), false, "warning" as never, 2000);

    try {
      tip(i18n.t("messages.save.autosaveSavingMap"), false, "warning" as never, 3000);
      const archive = await prepareWorldArchive();
      await saveToStorage(archive);
      tip(i18n.t("messages.save.autosaveMapSaved"), false, "success", 2000);
      lastSavedAt = Date.now();
    } catch (error) {
      ERROR && console.error(error);
      tip(
        i18n.t("messages.save.autosaveFailed", {
          value: (error as Error)?.message || i18n.t("messages.common.unknownError")
        }),
        true,
        "error",
        4000
      );
    }
  }

  setInterval(autosave, MINUTE / 2);
}

// ─── Save reminder ────────────────────────────────────────────────────────────

const saveReminder = (() => {
  if (localStorage.getItem("noReminder")) return;

  const message = [
    "Please don't forget to save the project to desktop from time to time",
    "Please remember to save the map to your desktop",
    "Saving will ensure your data won't be lost in case of issues",
    "Safety is number one priority. Please save the map",
    "Don't forget to save your map on a regular basis!",
    "Just a gentle reminder for you to save the map",
    "Please don't forget to save your progress (saving to desktop is the best option)",
    "Don't want to get reminded about need to save? Press CTRL+Q"
  ];
  const interval = 15 * 60 * 1000;

  const reminderId = setInterval(() => {
    if (view.customization) return;
    tip(ra(message), true, "warn" as never, 2500);
  }, interval);

  return { reminderId, status: 1 };
})();

const saveReminderState = saveReminder ?? { reminderId: 0, status: 0 };

export function toggleSaveReminder(): void {
  if (saveReminderState.status) {
    tip(i18n.t("messages.save.saveReminderTurnedOff"), true, "warn" as never, 2000);
    clearInterval(saveReminderState.reminderId);
    localStorage.setItem("noReminder", "true");
    saveReminderState.status = 0;
  } else {
    tip(i18n.t("messages.save.saveReminderTurnedPress"), true, "warn" as never, 2000);
    localStorage.removeItem("noReminder");
    saveReminderState.status = 1;
    saveReminderState.reminderId = setInterval(
      () => {
        if (view.customization) return;
        tip(ra(["Please remember to save the map to your desktop"]), true, "warn" as never, 2500);
      },
      15 * 60 * 1000
    );
  }
}
