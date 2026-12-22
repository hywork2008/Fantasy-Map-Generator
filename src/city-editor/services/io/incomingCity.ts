import { gunzipSync, gzipSync } from "fflate";
import { sameBuildingHeightLimit, validBuildingHeightLimit } from "@/city-editor/generators/buildingHeightLimits";
import {
  DEFAULT_BUILDING_HEIGHT_POLICY,
  sameBuildingHeightPolicy,
  validBuildingHeightPolicy,
  validHousingAreaSettings
} from "@/city-editor/generators/buildingHeightPolicy";
import { elevationReliefScale, elevationRotationDegrees } from "@/city-editor/generators/elevationPreset";
import { generationStageDefinitions } from "@/city-editor/generators/generation/stages";
import {
  defaultPopulationSettings,
  MAX_CITY_POPULATION,
  validPopulationSettings
} from "@/city-editor/generators/populationPlan";
import { riverDropMeters } from "@/city-editor/generators/riverSurface";
import { joinStrandedRoadsToCrossings } from "@/city-editor/generators/site/strandedRoads";
import { repairRiverBeds } from "@/city-editor/generators/terrainField/corridor";
import { readMaxPatchesPreference } from "@/city-editor/services/browserPreferences";
import type { IncomingOrigin } from "@/city-editor/types/contracts/incomingCity";
import type { CityDocument } from "@/city-editor/types/document";
import type { GenerationStage } from "@/city-editor/types/generation";
import { isFortReliefSetting, isFortTerrainSetting } from "@/city-editor/types/generationSettings";
import { isBurialCultureProfile } from "@/data/burialCultures";
import { isCivilizationContext } from "@/data/civilizationTraditions";
import { editorText } from "@/i18n/editorMessages";
import {
  FIXED_SITE_CROSSING_BUDGETS,
  fixedCrossingsMatchFrame,
  validFixedBurgCrossings
} from "@/services/fixedBurgCrossingContract";
import { validRegionalContext } from "@/types/cityRegional";
import { isRequiredSiteBounds, populationWindowMeters, requiredSiteExtent } from "@/utils/requiredSiteBounds";
import { validUrbanMorphology } from "@/utils/urbanMorphology";
import { parseDocument } from "./documentCodec";

// FMG world map → City Editor hand-off, and shareable-link reproduction.
//
// The Burg editor writes a BurgSiteDescriptor JSON to sessionStorage and opens
// this page in a fresh tab; `window.open` copies the opener's sessionStorage into
// the new same-origin browsing context. A payload may also arrive base64url-encoded
// in the URL fragment — either a raw BurgSiteDescriptor (City Generator's
// `city/#…` links) or a City Editor share that also carries seed, grid and
// generation settings so a standalone roll can be reproduced.
//
// No world-map imports: this file only knows the type-only BurgSiteDescriptor
// copy in types/contracts/burgSiteDescriptor (DESCRIPTOR_VERSION gates incompatible
// payloads). Keep CITY_SITE_KEY in sync with src/controllers/burg-editor.ts.

import { DESCRIPTOR_VERSION } from "@/city-editor/data/siteDescriptor";
import {
  type CitySizePreset,
  fitUndersizedTownFrame,
  isCitySizePreset,
  seaPortShoreDistanceMeters,
  sizePresetForExtent,
  townMeshExtentMeters
} from "@/city-editor/generators/document";
import { hasForestState, validForestSettings } from "@/city-editor/generators/forestSettings";
import { DEFAULT_PATCH_PARAMS } from "@/city-editor/generators/patches";
import { sanitizeBurgSiteEconomy } from "@/city-editor/generators/site/burgSiteEconomy";
import { resolvePortFrontages } from "@/city-editor/generators/site/portFrontages";
import { DEFAULT_SITE_CONFIG } from "@/city-editor/generators/site/siteConfig";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GridKind } from "@/city-editor/types/contracts/document";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { isHistoricalPeriod } from "@/types/historicalPeriod";

/** sessionStorage key the FMG Burg editor writes before `window.open`. */
export const CITY_SITE_KEY = "fmg.citySite";

export const CITY_EDITOR_SHARE_KIND = "fmg-city-editor-share";
export const CITY_EDITOR_SHARE_VERSION = 1;

export interface CityEditorShare {
  kind: typeof CITY_EDITOR_SHARE_KIND;
  version: 1 | 2 | 3 | 4;
  seed: string;
  grid: GridKind;
  size: CitySizePreset;
  hexSizeMeters?: number;
  gridSeed?: string;
  /** Exact generator input, including a reused population mesh or local edits. */
  input?: CityDocument;
  /** Replay this checkpoint instead of automatically completing the city. */
  stage?: GenerationStage["id"];
  debugFailure?: boolean;
  patchParams?: {
    nPatches: number;
    relaxCount: number;
    relaxPasses: number;
    rimGrowthPercent?: number;
    maxPatches?: number;
  };
  /** Evolution import whose block width should follow the fitted town cells. */
  measureBlockSize?: boolean;
  settings: Omit<GenerationSettings, "descriptor">;
  descriptor?: BurgSiteDescriptor;
}

export interface IncomingCity {
  share: CityEditorShare;
  origin: IncomingOrigin;
}

export interface IncomingLookup {
  /** `location.hash`, with or without the leading '#'. */
  hash?: string | null;
  /** `sessionStorage['fmg.citySite']`. */
  session?: string | null;
}

/**
 * Parse + shape-check a descriptor JSON string. Returns null (logging why) on
 * malformed JSON or a `version` this build does not understand — the caller then
 * falls back to standalone mode rather than feeding the pipeline garbage.
 */
export function parseDescriptor(json: string): BurgSiteDescriptor | null {
  return asDescriptor(parseJson(json));
}

/** Parse a City Editor share, a raw BurgSiteDescriptor, or null. */
export function parseIncomingPayload(json: string): CityEditorShare | null {
  const raw = parseJson(json);
  const share = asShare(raw);
  if (share) return share;
  const descriptor = asDescriptor(raw);
  return descriptor ? shareFromDescriptor(descriptor) : null;
}

/** Margin kept around the town mesh so roads, rivers and bridges visibly meet it. */
const REGIONAL_MARGIN_RATIO = 1.3;
const REGIONAL_REQUIRED_MARGIN_METERS = 80;

/**
 * A regional hand-off describes a wide window, but only the town mesh and the
 * way roads, water and bridges join it matter. The display frame is therefore
 * the mesh plus a margin (and any required bridge/frontage bounds), not the
 * full FMG window. Returns null when the window is already that tight.
 */
export function regionalDisplayExtent(descriptor: BurgSiteDescriptor): number | null {
  if (!descriptor.regionalContext) return null;
  const frame = { ...descriptor.frame, regionalMode: true, extentMeters: ownWindowMeters(descriptor) };
  const mesh = townMeshExtentMeters(
    frame,
    descriptor.burg.waterAccess?.port.river === true,
    descriptor.burg.riverPlacement?.bankDistanceMeters,
    seaPortShoreDistanceMeters(descriptor)
  );
  const required = descriptor.frame.requiredBounds
    ? requiredSiteExtent(descriptor.frame.requiredBounds) + 2 * REGIONAL_REQUIRED_MARGIN_METERS
    : 0;
  const extent = Math.ceil(Math.max(mesh * REGIONAL_MARGIN_RATIO, required) / 10) * 10;
  return extent < ownWindowMeters(descriptor) - 0.5 ? extent : null;
}

/** The town's own window: a window FMG widened to the meshless editor's generation range keeps it apart (W2c of
 * docs/plan/ce-meshless-widened-frame.md). The geometry beyond it is read by the meshless editor alone. */
function ownWindowMeters(descriptor: BurgSiteDescriptor): number {
  return descriptor.frame.townExtentMeters ?? descriptor.frame.extentMeters;
}

export function shareFromDescriptor(
  source: BurgSiteDescriptor,
  maxPatches = readMaxPatchesPreference()
): CityEditorShare {
  source = resolvePortFrontages(source);
  const descriptor = joinStrandedRoadsToCrossings(source);
  const minimumExtent = descriptor.frame.requiredBounds ? requiredSiteExtent(descriptor.frame.requiredBounds) : 0;
  const population = populationWindowMeters(descriptor.frame.cityRadiusMeters);
  const own = ownWindowMeters(descriptor);
  const proposedFit = fitUndersizedTownFrame(descriptor.frame.cityRadiusMeters, own, maxPatches);
  // Water that does not fit the smaller frame keeps the display extent.
  // Patch count follows the population window: a hamlet still uses its Micro
  // or Tiny count, and a town whose window already matches keeps the default.
  const fit =
    !descriptor.regionalContext && proposedFit && proposedFit.extentMeters >= minimumExtent ? proposedFit : null;
  const { townExtentMeters: _own, ...frame } = descriptor.frame;
  const fitted = fit
    ? { ...descriptor, frame: { ...frame, extentMeters: fit.extentMeters } }
    : descriptor.regionalContext
      ? {
          ...descriptor,
          frame: {
            ...frame,
            regionalMode: true,
            extentMeters: regionalDisplayExtent(descriptor) ?? own
          }
        }
      : { ...descriptor, frame: { ...frame, extentMeters: own } };
  const blockedByWater = !fit && proposedFit != null && minimumExtent > proposedFit.extentMeters;
  const townGrid =
    fit ??
    (blockedByWater || descriptor.regionalContext
      ? fitUndersizedTownFrame(descriptor.frame.cityRadiusMeters, population, maxPatches)
      : null);
  return {
    kind: CITY_EDITOR_SHARE_KIND,
    version: CITY_EDITOR_SHARE_VERSION,
    seed: descriptor.burg.seed,
    grid: "evolution",
    size: fit?.size ?? sizePresetForExtent(own),
    gridSeed: descriptor.burg.seed,
    patchParams: townGrid
      ? {
          nPatches: townGrid.nPatches,
          relaxCount: DEFAULT_PATCH_PARAMS.relaxCount,
          relaxPasses: DEFAULT_PATCH_PARAMS.relaxPasses
        }
      : descriptor.urbanMorphology && descriptor.urbanMorphology.wallPhases.length > 1
        ? {
            nPatches: Math.min(48, maxPatches),
            relaxCount: DEFAULT_PATCH_PARAMS.relaxCount,
            relaxPasses: DEFAULT_PATCH_PARAMS.relaxPasses
          }
        : undefined,
    measureBlockSize: townGrid ? true : undefined,
    settings: {
      buildingHeightPolicy: { ...DEFAULT_BUILDING_HEIGHT_POLICY },
      config: structuredClone(DEFAULT_SITE_CONFIG),
      ...(descriptor.burg.population >= 1 &&
      descriptor.burg.population <= MAX_CITY_POPULATION &&
      descriptor.urbanMorphology
        ? { population: { ...defaultPopulationSettings(descriptor.burg.population), source: "fmg" as const } }
        : {})
    },
    descriptor: fitted
  };
}

export function buildShare(input: {
  seed: string;
  grid: GridKind;
  size: CitySizePreset;
  hexSizeMeters?: number;
  gridSeed?: string;
  input?: CityDocument;
  stage?: GenerationStage["id"];
  debugFailure?: boolean;
  patchParams?: CityEditorShare["patchParams"];
  measureBlockSize?: boolean;
  settings: GenerationSettings;
  descriptor?: BurgSiteDescriptor;
}): CityEditorShare {
  const { descriptor: _ignored, ...settings } = input.settings;
  const fortressShare = !!input.settings.townFortification || !!input.input?.bastionedTown;
  const share: CityEditorShare = {
    kind: CITY_EDITOR_SHARE_KIND,
    version:
      input.settings.forestSettings !== undefined || (input.input && hasForestState(input.input))
        ? 4
        : input.settings.townFortification?.dimensionPolicy === "artillery-v1" || input.input?.bastionedTown?.military
          ? 3
          : fortressShare
            ? 2
            : 1,
    seed: input.seed,
    grid: input.grid,
    size: input.size,
    settings: structuredClone(settings)
  };
  if (input.hexSizeMeters != null) share.hexSizeMeters = input.hexSizeMeters;
  if (input.gridSeed != null) share.gridSeed = input.gridSeed;
  if (input.input) share.input = structuredClone(input.input);
  if (input.stage) share.stage = input.stage;
  if (input.debugFailure) share.debugFailure = true;
  if (input.patchParams) share.patchParams = { ...input.patchParams };
  if (input.measureBlockSize) share.measureBlockSize = true;
  if (input.descriptor) share.descriptor = structuredClone(input.descriptor);
  return share;
}

/** Legacy seed tokens use base64url JSON; exact-input replays use gz.<base64url gzip>. */
export function encodeShare(share: CityEditorShare): string {
  const bytes = new TextEncoder().encode(JSON.stringify(share));
  // Mesh snapshots are repetitive: gzip keeps exact failure replays practical
  // as URL fragments while seed-only and legacy tokens retain their format.
  return share.input ? `gz.${toBase64Url(gzipSync(bytes, { mtime: 0 }))}` : toBase64Url(bytes);
}

/** Inverse of `encodeShare`; also accepts a City Generator descriptor token. */
export function decodeShare(token: string): CityEditorShare | null {
  let json: string;
  try {
    json = shareJson(token);
  } catch {
    console.warn("City Editor: shareable-link payload is not valid base64url");
    return null;
  }
  return parseIncomingPayload(json);
}

function shareJson(token: string): string {
  const bytes = token.startsWith("gz.") ? gunzipSync(fromBase64Url(token.slice(3))) : fromBase64Url(token);
  return new TextDecoder().decode(bytes);
}

/** Full `origin + path + #<payload>` URL that reopens `share`. */
export function cityLinkFor(share: CityEditorShare, base = locationBase()): string {
  return `${base}#${encodeShare(share)}`;
}

/** Pure resolver. A fragment payload (explicit link) wins over a stashed
 * hand-off; a malformed fragment falls through to the stash. */
export function resolveIncomingCity(lookup: IncomingLookup): IncomingCity | null {
  const token = (lookup.hash ?? "").replace(/^#/, "").trim();
  if (token) {
    const share = decodeShare(token);
    if (!share) {
      let raw: unknown;
      try {
        raw = parseJson(shareJson(token));
      } catch {
        raw = null;
      }
      if (hasRegionalPayload(raw))
        throw new Error(editorText("cityEditor.messages.invalidFMGRegionDataRetrieveItAgainFromFMG"));
    }
    if (share) return { share, origin: "link" };
  }
  if (lookup.session) {
    const share = parseIncomingPayload(lookup.session);
    if (share) return { share, origin: "world" };
    if (hasRegionalPayload(parseJson(lookup.session)))
      throw new Error(editorText("cityEditor.messages.invalidFMGRegionDataRetrieveItAgainFromFMG"));
  }
  return null;
}

function hasRegionalPayload(raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  const descriptor = raw.kind === CITY_EDITOR_SHARE_KIND ? raw.descriptor : raw;
  return isRecord(descriptor) && descriptor.regionalContext !== undefined;
}

/** Read the descriptor/share handed off by the world map (or carried in a link). */
export function readIncomingCity(): IncomingCity | null {
  return resolveIncomingCity({
    hash: typeof location === "undefined" ? "" : location.hash,
    session: safeSessionGet(CITY_SITE_KEY)
  });
}

/** Drop the hand-off so a reload of this tab stays standalone. */
export function forgetIncomingCity(): void {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(CITY_SITE_KEY);
  } catch {
    /* storage blocked — nothing to clear */
  }
  if (typeof location !== "undefined" && location.hash) {
    history.replaceState(null, "", location.pathname + location.search);
  }
}

// --- helpers -----------------------------------------------------------------

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    console.warn("City Editor: incoming payload is not valid JSON");
    return null;
  }
}

function asDescriptor(raw: unknown): BurgSiteDescriptor | null {
  if (
    isRecord(raw) &&
    raw.farmlandAreaHectares !== undefined &&
    (!isFiniteNumber(raw.farmlandAreaHectares) || raw.farmlandAreaHectares < 0)
  )
    return warnShape("descriptor.farmlandAreaHectares");
  if (!isRecord(raw)) return warnShape("root object");
  if (raw.version !== 2 && raw.version !== DESCRIPTOR_VERSION) {
    if (raw.kind === CITY_EDITOR_SHARE_KIND) return null;
    console.warn(
      `City Editor: incoming descriptor version ${String(raw.version)} != expected ${DESCRIPTOR_VERSION}; ignoring`
    );
    return null;
  }
  if (raw.regionalContext !== undefined && (raw.version !== 3 || !validRegionalContext(raw.regionalContext)))
    return warnShape("regionalContext");
  if (!isRecord(raw.burg) || typeof raw.burg.seed !== "string") return warnShape("burg.seed");
  if (!isRecord(raw.frame) || !isFiniteNumber(raw.frame.extentMeters) || !isFiniteNumber(raw.frame.cityRadiusMeters)) {
    return warnShape("frame.extentMeters / frame.cityRadiusMeters");
  }
  if (
    raw.frame.requiredBounds !== undefined &&
    (!isRequiredSiteBounds(raw.frame.requiredBounds) ||
      requiredSiteExtent(raw.frame.requiredBounds) > raw.frame.extentMeters)
  )
    return warnShape("frame.requiredBounds outside frame or invalid");
  if (
    raw.fixedCrossings !== undefined &&
    (!validFixedBurgCrossings(raw.fixedCrossings, FIXED_SITE_CROSSING_BUDGETS) ||
      !fixedCrossingsMatchFrame(raw.fixedCrossings, raw.frame))
  )
    return warnShape("fixedCrossings origin or requiredBounds mismatch");
  if (raw.regionalContext !== undefined) {
    const region = raw.regionalContext as import("@/types/cityRegional").RegionalContext;
    const half = raw.frame.extentMeters / 2;
    const b = region.coverageBounds;
    if (
      b.minX > -half ||
      b.minY > -half ||
      b.maxX < half ||
      b.maxY < half ||
      region.settlements.some(s => s.burgId === (raw.burg as Record<string, unknown>).id)
    )
      return warnShape("regional coverage / target burg");
  }
  if (raw.urbanMorphology !== undefined && !validUrbanMorphology(raw.urbanMorphology))
    return warnShape("urbanMorphology");
  if (raw.burialProfile !== undefined && !isBurialCultureProfile(raw.burialProfile)) return warnShape("burialProfile");
  // An unreadable civilization block only loses the culture-aware landmarks.
  if (raw.civilization !== undefined && !isCivilizationContext(raw.civilization)) delete raw.civilization;
  if (isRecord(raw.climate)) {
    const c = raw.climate;
    const monthly = c.monthlyPrecipitationMm;
    const hasRain = [
      "annualPrecipitationMm",
      "monthlyPrecipitationMm",
      "precipitationModelVersion",
      "precipitationSeasonalitySource",
      "precipitationSeasonalityConfidence"
    ].some(k => c[k] !== undefined);
    const valid =
      Array.isArray(monthly) &&
      monthly.length === 12 &&
      monthly.every(v => isFiniteNumber(v) && v >= 0) &&
      isFiniteNumber(c.annualPrecipitationMm) &&
      c.annualPrecipitationMm >= 0 &&
      typeof c.precipitationModelVersion === "string" &&
      c.precipitationModelVersion.length > 0 &&
      ["modeledSeasonality", "uniformFallback", "uniformAssumption"].includes(
        String(c.precipitationSeasonalitySource)
      ) &&
      isFiniteNumber(c.precipitationSeasonalityConfidence) &&
      c.precipitationSeasonalityConfidence >= 0 &&
      c.precipitationSeasonalityConfidence <= 1 &&
      Math.abs(monthly.reduce((sum: number, v: number) => sum + v, 0) - c.annualPrecipitationMm) <=
        Math.max(1e-8, c.annualPrecipitationMm * 1e-12);
    // Discard the entire optional block: missing months must never become an invented dry season.
    if (hasRain && !valid)
      for (const k of [
        "annualPrecipitationMm",
        "monthlyPrecipitationMm",
        "precipitationModelVersion",
        "precipitationSeasonalitySource",
        "precipitationSeasonalityConfidence"
      ])
        delete c[k];
  }
  if (!Array.isArray(raw.rivers) || !Array.isArray(raw.roads)) return warnShape("rivers[] / roads[]");
  if (raw.economy !== undefined) {
    const economy = sanitizeBurgSiteEconomy(raw.economy);
    if (economy) raw.economy = economy;
    else delete raw.economy;
  }
  if (raw.waterbody !== null && !isRecord(raw.waterbody)) return warnShape("waterbody");
  if (raw.regionalContext !== undefined) raw.frame.regionalMode = true;
  else delete raw.frame.regionalMode;
  return resolvePortFrontages(raw as unknown as BurgSiteDescriptor);
}

function asShare(raw: unknown): CityEditorShare | null {
  if (!isRecord(raw)) return null;
  if (raw.kind !== CITY_EDITOR_SHARE_KIND) return null;
  if (raw.version !== 1 && raw.version !== 2 && raw.version !== 3 && raw.version !== 4) {
    console.warn(
      `City Editor: incoming share version ${String(raw.version)} != expected ${CITY_EDITOR_SHARE_VERSION}; ignoring`
    );
    return null;
  }
  if (typeof raw.seed !== "string" || !raw.seed) return warnShape("share.seed");
  if (!isGridKind(raw.grid)) return warnShape("share.grid");
  if (!isSize(raw.size)) return warnShape("share.size");
  const settings = asSettings(raw.settings);
  if (!settings) return warnShape("share.settings");
  if (settings.forestSettings !== undefined && raw.version !== 4) return warnShape("share.version");
  if (settings.townFortification?.dimensionPolicy === "artillery-v1" && raw.version !== 3 && raw.version !== 4)
    return warnShape("share.version");
  const share: CityEditorShare = {
    kind: CITY_EDITOR_SHARE_KIND,
    version: raw.version,
    seed: raw.seed,
    grid: raw.grid,
    size: raw.size,
    settings
  };
  if (raw.input !== undefined) {
    if (isRecord(raw.input)) repairRiverBeds(raw.input as unknown as CityDocument);
    const input = parseDocument(JSON.stringify(raw.input));
    if (!input || input.fabric) return warnShape("share.input");
    if (!sameBuildingHeightPolicy(input.buildingHeightPolicy, settings.buildingHeightPolicy))
      return warnShape("share.heightPolicy");
    if (!sameBuildingHeightLimit(input.buildingHeightLimit, settings.buildingHeightLimit))
      return warnShape("share.heightLimit");
    share.input = input;
    if (hasForestState(input) && raw.version !== 4) return warnShape("share.version");
    if (input.bastionedTown?.military && raw.version !== 3 && raw.version !== 4) return warnShape("share.version");
  }
  if (raw.stage !== undefined) {
    const stage = generationStageDefinitions(settings).find(s => s.id === raw.stage);
    if (!stage) return warnShape("share.stage");
    share.stage = stage.id;
  }
  if (raw.debugFailure === true) share.debugFailure = true;
  if (isFiniteNumber(raw.hexSizeMeters)) share.hexSizeMeters = raw.hexSizeMeters;
  if (typeof raw.gridSeed === "string" && raw.gridSeed) share.gridSeed = raw.gridSeed;
  const patch = asPatchParams(raw.patchParams);
  if (patch) share.patchParams = patch;
  if (raw.measureBlockSize === true) share.measureBlockSize = true;
  if (raw.descriptor !== undefined) {
    const descriptor = asDescriptor(raw.descriptor);
    if (!descriptor) return warnShape("share.descriptor");
    share.descriptor = descriptor;
  }
  return share;
}

function asSettings(raw: unknown): Omit<GenerationSettings, "descriptor"> | null {
  if (!isRecord(raw)) return { config: structuredClone(DEFAULT_SITE_CONFIG) };
  if (!validForestSettings(raw.forestSettings)) return null;
  const config = isRecord(raw.config)
    ? (raw.config as unknown as GenerationSettings["config"])
    : structuredClone(DEFAULT_SITE_CONFIG);
  if (raw.facilityLayout !== undefined && raw.facilityLayout !== "population") return null;
  if (raw.buildingPattern !== undefined && !["legacy", "medieval"].includes(String(raw.buildingPattern))) return null;
  if (
    !validBuildingHeightPolicy(raw.buildingHeightPolicy) ||
    !validHousingAreaSettings(raw) ||
    !validBuildingHeightLimit(raw.buildingHeightLimit)
  )
    return null;
  const settings: Omit<GenerationSettings, "descriptor"> = {
    ...(raw.forestSettings ? { forestSettings: { ...raw.forestSettings } } : {}),
    config,
    buildingHeightPolicy: raw.buildingHeightPolicy ? { ...raw.buildingHeightPolicy } : undefined,
    buildingHeightLimit: raw.buildingHeightLimit ? { ...raw.buildingHeightLimit } : undefined
  };
  if (raw.housingAreaScale !== undefined) settings.housingAreaScale = raw.housingAreaScale as number;
  if (raw.housingAreaPasses !== undefined) settings.housingAreaPasses = raw.housingAreaPasses as number;
  if (raw.mode !== undefined) {
    if (raw.mode !== "city" && raw.mode !== "fort" && raw.mode !== "terrain") return null;
    settings.mode = raw.mode;
  }
  if (raw.population !== undefined) {
    if (!validPopulationSettings(raw.population)) return null;
    settings.population = structuredClone(raw.population);
  }
  if (raw.generationMethod !== undefined) {
    if (!["mesh-first", "skeleton-first"].includes(String(raw.generationMethod))) return null;
    settings.generationMethod = raw.generationMethod as GenerationSettings["generationMethod"];
  }
  if (raw.wallShape !== undefined) {
    if (!["auto", "organic", "round", "oval", "square", "polygon", "bastioned"].includes(String(raw.wallShape)))
      return null;
    settings.wallShape = raw.wallShape as GenerationSettings["wallShape"];
  }
  if (raw.wallSides !== undefined) {
    if (!isFiniteNumber(raw.wallSides) || !Number.isInteger(raw.wallSides) || raw.wallSides < 3 || raw.wallSides > 12)
      return null;
    settings.wallSides = raw.wallSides;
  }
  if (raw.moats !== undefined) {
    if (!isRecord(raw.moats)) return null;
    const { town, castle } = raw.moats;
    if ((town !== undefined && typeof town !== "boolean") || (castle !== undefined && typeof castle !== "boolean"))
      return null;
    settings.moats = { town, castle };
  }
  if (raw.terraces !== undefined) {
    if (!isRecord(raw.terraces) || !isFiniteNumber(raw.terraces.stepMeters) || raw.terraces.stepMeters <= 0)
      return null;
    settings.terraces = { stepMeters: raw.terraces.stepMeters };
  }
  if (raw.terrainField !== undefined) {
    if (!isRecord(raw.terrainField)) return null;
    const template = raw.terrainField.template;
    if (
      template !== "noise" &&
      template !== "crag" &&
      template !== "spur" &&
      template !== "meander" &&
      template !== "escarpment" &&
      template !== "dome" &&
      template !== "cells"
    )
      return null;
    const sample = raw.terrainField.sampleMeters;
    if (sample !== undefined && (!isFiniteNumber(sample) || sample <= 0 || sample > 16)) return null;
    settings.terrainField = { template, ...(sample !== undefined ? { sampleMeters: sample } : {}) };
  }
  if (raw.facilityLayout === "population") settings.facilityLayout = "population";
  if (raw.buildingPattern !== undefined) settings.buildingPattern = raw.buildingPattern as "legacy" | "medieval";
  if (["auto", "organic", "classic", "circulade", "bram"].includes(String(raw.layout)))
    settings.layout = raw.layout as GenerationSettings["layout"];
  if (raw.riverPlacement === "through" || raw.riverPlacement === "outside" || raw.riverPlacement === "outsideNear")
    settings.riverPlacement = raw.riverPlacement;
  if (
    raw.elevationPreset === "flat" ||
    raw.elevationPreset === "slope" ||
    raw.elevationPreset === "dome" ||
    raw.elevationPreset === "basin" ||
    raw.elevationPreset === "valley"
  )
    settings.elevationPreset = raw.elevationPreset;
  if (isFiniteNumber(raw.elevationRelief)) settings.elevationRelief = elevationReliefScale(raw.elevationRelief);
  if (isFortTerrainSetting(raw.fortTerrain)) settings.fortTerrain = raw.fortTerrain;
  if (isFortReliefSetting(raw.fortRelief)) settings.fortRelief = raw.fortRelief;
  if (raw.fortGround === "natural") settings.fortGround = raw.fortGround;
  if (isFiniteNumber(raw.elevationRotation))
    settings.elevationRotation = elevationRotationDegrees(raw.elevationRotation);
  if (isFiniteNumber(raw.riverDropMeters)) settings.riverDropMeters = riverDropMeters(raw.riverDropMeters);
  if (isFiniteNumber(raw.walledAreaShare)) settings.walledAreaShare = raw.walledAreaShare;
  if (raw.townWallRings === "single" || raw.townWallRings === "double") settings.townWallRings = raw.townWallRings;
  if (raw.innerWallState === "standing" || raw.innerWallState === "razed") settings.innerWallState = raw.innerWallState;
  if (raw.townWallBuildOrder === "outer-first" || raw.townWallBuildOrder === "inner-first")
    settings.townWallBuildOrder = raw.townWallBuildOrder;
  if (isFiniteNumber(raw.urbanNPatches)) settings.urbanNPatches = raw.urbanNPatches;
  if (raw.urbanCoreMode === "legacy" || raw.urbanCoreMode === "compact") settings.urbanCoreMode = raw.urbanCoreMode;
  if (isRecord(raw.streets)) settings.streets = raw.streets as GenerationSettings["streets"];
  if (isHistoricalPeriod(raw.historicalPeriod)) settings.historicalPeriod = raw.historicalPeriod;
  const retry = raw.generationRetry;
  if (
    isRecord(retry) &&
    typeof retry.seed === "string" &&
    typeof retry.inputKey === "string" &&
    Number.isSafeInteger(retry.attempt) &&
    (retry.attempt as number) > 0 &&
    (retry.castleStreetLinks === undefined || typeof retry.castleStreetLinks === "boolean") &&
    (retry.castleOutward === undefined || typeof retry.castleOutward === "boolean") &&
    (retry.singleWallFallback === undefined || typeof retry.singleWallFallback === "string")
  )
    settings.generationRetry = {
      seed: retry.seed,
      attempt: retry.attempt as number,
      inputKey: retry.inputKey,
      ...(retry.castleStreetLinks ? { castleStreetLinks: true } : {}),
      ...(retry.castleOutward ? { castleOutward: true } : {}),
      ...(retry.singleWallFallback !== undefined ? { singleWallFallback: retry.singleWallFallback } : {})
    };
  if (raw.burialProfile !== undefined) {
    if (!isBurialCultureProfile(raw.burialProfile)) return null;
    settings.burialProfile = structuredClone(raw.burialProfile);
  }
  if (raw.townFortification !== undefined) {
    const fort = raw.townFortification;
    if (
      !isRecord(fort) ||
      fort.kind !== "bastioned" ||
      (fort.outworks !== "none" && fort.outworks !== "ravelins") ||
      (fort.ditch !== "dry" && fort.ditch !== "wet") ||
      (fort.streetPlan !== "radial" && fort.streetPlan !== "organic") ||
      (fort.dimensionPolicy !== undefined &&
        fort.dimensionPolicy !== "legacy" &&
        fort.dimensionPolicy !== "artillery-v1")
    )
      return null;
    settings.townFortification = {
      kind: "bastioned",
      outworks: fort.outworks,
      ditch: fort.ditch,
      streetPlan: fort.streetPlan,
      ...(fort.dimensionPolicy !== undefined ? { dimensionPolicy: fort.dimensionPolicy } : {})
    };
  }
  return settings;
}

function asPatchParams(raw: unknown): CityEditorShare["patchParams"] | undefined {
  if (!isRecord(raw)) return undefined;
  if (!isFiniteNumber(raw.nPatches) || !isFiniteNumber(raw.relaxCount) || !isFiniteNumber(raw.relaxPasses)) {
    return undefined;
  }
  return {
    nPatches: raw.nPatches,
    relaxCount: raw.relaxCount,
    relaxPasses: raw.relaxPasses,
    ...(isFiniteNumber(raw.rimGrowthPercent) ? { rimGrowthPercent: raw.rimGrowthPercent } : {}),
    ...(isFiniteNumber(raw.maxPatches) ? { maxPatches: raw.maxPatches } : {})
  };
}

function isGridKind(v: unknown): v is GridKind {
  return v === "hex" || v === "voronoi" || v === "evolution";
}

function isSize(v: unknown): v is CitySizePreset {
  return isCitySizePreset(v);
}

function safeSessionGet(key: string): string | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function locationBase(): string {
  return typeof location === "undefined" ? "" : location.origin + location.pathname;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function warnShape(what: string): null {
  console.warn(`City Editor: incoming payload is missing or malformed at ${what}`);
  return null;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(token: string): Uint8Array {
  const b64 = token.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (token.length % 4)) % 4);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
