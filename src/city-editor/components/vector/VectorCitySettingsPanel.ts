import {
  BUILDING_APPEARANCE_CLIMATES,
  BUILDING_APPEARANCE_PROFILES,
  BUILDING_WALL_FINISHES,
  type BuildingAppearanceProfile
} from "@/buildings/appearance/types";
import { CLIMATE_LABELS, WALL_LABELS } from "@/city-editor/components/buildingAppearanceControls";
import { buildingHeightLimitControls } from "@/city-editor/components/buildingHeightLimitControls";
import { DEFAULT_BUILDING_HEIGHT_POLICY } from "@/city-editor/generators/buildingHeightPolicy";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/generators/castlePatterns";
import {
  ELEVATION_PRESETS,
  ELEVATION_RELIEF_MAX,
  ELEVATION_RELIEF_MIN,
  ELEVATION_RELIEF_STEP,
  elevationReliefScale
} from "@/city-editor/generators/elevationPreset";
import { FACILITY_LABELS, type FacilityKind, MAX_FACILITY_COUNT } from "@/city-editor/generators/facilitySettings";
import {
  portTargets,
  RIVER_FORMS,
  RIVER_PLACEMENTS,
  riverConfig,
  riverSettings,
  withPortTargets
} from "@/city-editor/generators/site/siteConfig";
import {
  chosenSettlementGroup,
  FORT_APPROACH_MODES,
  MAX_CASTLE_RISE_METERS
} from "@/city-editor/generators/vector/generation/castleChoice";
import { restyleVectorCastle } from "@/city-editor/generators/vector/generation/castleWorks";
import type { VectorEditorGenerationInput } from "@/city-editor/generators/vector/generation/editorInput";
import {
  VECTOR_FACILITY_KINDS,
  vectorPlacedFacilityCount
} from "@/city-editor/generators/vector/generation/facilityCounts";
import { fortApproachCompatible } from "@/city-editor/generators/vector/generation/fortApproach";
import { VECTOR_BIOMES, vectorHousingCulture } from "@/city-editor/generators/vector/generation/housingCulture";
import {
  resolveVectorSettlementGroup,
  SETTLEMENT_GROUPS,
  usesCompoundEngine,
  vectorSettlementWallLess
} from "@/city-editor/generators/vector/generation/settlementGroup";
import {
  matchesVectorUrbanFingerprint,
  vectorUrbanFingerprint
} from "@/city-editor/generators/vector/generation/urbanState";
import { MIN_VECTOR_WALL_SHARE, VECTOR_WALL_SHAPES } from "@/city-editor/generators/vector/generation/wallShape";
import {
  DEFAULT_WALL_TOWER_SPACING_METERS,
  WALL_TOWER_SPACING_RANGE,
  wallTowerSpacingMeters
} from "@/city-editor/generators/wallTowerSpacing";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { CastleStyle } from "@/city-editor/types/contracts/castlePatterns";
import type { CoastShape, RiverForm, RiverPlacement, RiverSetting } from "@/city-editor/types/contracts/siteConfig";
import type { GenerationSettings } from "@/city-editor/types/generation";
import {
  type ElevationPreset,
  FORT_RELIEF_SETTINGS,
  FORT_TERRAIN_SETTINGS,
  type FortReliefSetting,
  type FortTerrainSetting,
  type SettlementGroup,
  TERRAIN_ARCHETYPE_SETTINGS,
  TERRAIN_RELIEF_CLASS_SETTINGS,
  TERRAIN_WATER_PRESETS,
  type TerrainArchetypeSetting,
  type TerrainReliefClassSetting,
  type TerrainWaterPreset
} from "@/city-editor/types/generationSettings";
import type { TerrainTemplateId } from "@/city-editor/types/terrain";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { BURIAL_CULTURE_PRESETS, getBurialCulturePreset } from "@/data/burialCultures";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";

const text = (key: string) => editorText(`cityEditor.vector.settings.${key}` as EditorMessageKey);

/**
 * The city settings of the meshless editor: the generation settings it reads on Generate city (site, features,
 * walls, layout, period, burial, buildings, forest) and the housing culture, set here without the mesh editor's
 * panels. The settings are the editor input's, edited in place; the housing culture applies to the open city at
 * once, as it only changes the look of its houses, towers and gates.
 */
/** The settings of the town wall, unused by a roadside village and a group without a town wall. */
const WALL_SETTINGS = new Set([
  "walls",
  "wallMaterial",
  "wallCoast",
  "wallShape",
  "wallSides",
  "townWallRings",
  "walledAreaShare",
  "wallTowerSpacing",
  "townWallBuildOrder",
  "innerWallState",
  "townMoat"
]);

/** What some of them say while they are in use. */
const WALL_HINTS: Readonly<Record<string, string>> = {
  walls: "wallsHint",
  walledAreaShare: "walledAreaShareHint",
  wallTowerSpacing: "wallTowerSpacingHint"
};

/** Castle settings a fort on natural ground does not read. */
const NATURAL_FORT_UNUSED = new Set(["castleSiteTerrain", "castleGround", "castleGroundRise"]);
/** The features a compound's own engine never lays (docs/plan/ce-meshless-burg-group-generation.md §4.0 (4)). */
const COMPOUND_UNUSED = new Set(["plaza", "temple", "shanty"]);

export function createVectorCitySettingsPanel(
  scope: EditorLifetime,
  parent: HTMLElement,
  input: VectorEditorGenerationInput,
  read: () => VectorCityDocument,
  commit: (doc: VectorCityDocument, label: string) => void,
  changed: () => void,
  options?: {
    hideSettlementGroup?: boolean;
    tabs?: { basic: HTMLElement; terrain: HTMLElement; walls: HTMLElement };
  }
) {
  const details = document.createElement("details"),
    summary = document.createElement("summary"),
    body = document.createElement("div");
  details.dataset.vectorCitySettings = "";
  summary.textContent = text("title");
  body.style.cssText = "display:flex;flex-direction:column;gap:6px;margin:10px 0";
  details.append(summary, body);
  if (!options?.tabs) parent.append(details);
  const s = (): GenerationSettings => input.settings;
  const row = (key: string, element: HTMLElement) => {
    const label = document.createElement("label");
    label.textContent = text(key);
    label.append(element);
    body.append(label);
    return element;
  };
  const select = <T extends string>(
    key: string,
    values: readonly T[],
    get: () => T,
    set: (value: T) => void,
    labelOf: (value: T) => string = value => value
  ) => {
    const element = document.createElement("select");
    element.dataset.citySetting = key;
    for (const value of values) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = labelOf(value);
      element.append(option);
    }
    element.value = get();
    scope.listen(element, "change", () => {
      set(element.value as T);
      changed();
      sync();
    });
    row(key, element);
    return { element, sync: () => (element.value = get()) };
  };
  const check = (key: string, get: () => boolean, set: (value: boolean) => void) => {
    const element = document.createElement("input");
    element.type = "checkbox";
    element.dataset.citySetting = key;
    element.checked = get();
    scope.listen(element, "change", () => {
      set(element.checked);
      changed();
      sync();
    });
    row(key, element);
    return { element, sync: () => (element.checked = get()) };
  };
  const auto = (value: string) => (value === "auto" || value === "" ? text("auto") : value);
  const linked = () => !!s().descriptor;
  const controls: { element: HTMLElement; sync: () => void }[] = [];
  const add = (c: { element: HTMLElement; sync: () => void }) => {
    controls.push(c);
    return c;
  };

  const periodControl = add(
    select(
      "historicalPeriod",
      HISTORICAL_PERIODS,
      () => s().historicalPeriod ?? "ageOfExploration",
      v => (s().historicalPeriod = v)
    )
  );
  // The settlement group generated, shared with the generation panel (docs/plan/ce-meshless-burg-group-generation.md
  // D3): an FMG city's too, to try another reading of its burg; its burg's own group is never changed.
  const settlementGroup = add(
    select<SettlementGroup>(
      "settlementGroup",
      SETTLEMENT_GROUPS,
      () => s().settlementGroup ?? "auto",
      v => {
        if (v === "auto") delete s().settlementGroup;
        else s().settlementGroup = v;
      },
      v => editorText(`cityEditor.vector.generation.settlementGroupOptions.${v}` as EditorMessageKey)
    )
  );
  // Geography: a standalone site only; an FMG city keeps its own coast and rivers.
  const coast = add(
    select<CoastShape>(
      "coast",
      ["none", "straight", "bay", "cape"],
      () => s().config.coast,
      v => (s().config = withPortTargets({ ...s().config, coast: v }))
    )
  );
  // Each river by where it runs and, apart, by its channel's form (docs/plan/ce-outskirts-workshop-sizes.md §8.21).
  const setRivers = (next: RiverSetting[]) => {
    const { riverForms: _forms, ...rest } = s().config;
    s().config = withPortTargets({ ...rest, ...riverConfig(next.slice(0, 2)) });
  };
  const placementAt = (i: number) =>
    select<RiverPlacement | "">(
      `river${i + 1}`,
      ["", ...RIVER_PLACEMENTS],
      () => riverSettings(s().config)[i]?.placement ?? "",
      v => {
        const next = riverSettings(s().config);
        if (v) next[i] = { placement: v, form: next[i]?.form ?? "gentle" };
        else next.splice(i, 1);
        setRivers(next.filter(Boolean));
      },
      value => (value ? value : text("noRiver"))
    );
  const formAt = (i: number) =>
    select<RiverForm>(
      `river${i + 1}Form`,
      RIVER_FORMS,
      () => riverSettings(s().config)[i]?.form ?? "gentle",
      v => {
        const next = riverSettings(s().config);
        if (!next[i]) return;
        next[i] = { ...next[i], form: v };
        setRivers(next);
      }
    );
  const rivers = [add(placementAt(0)), add(formAt(0)), add(placementAt(1)), add(formAt(1))];
  // Natural relief of a standalone site (docs/plan/ce-meshless-natural-relief.md §6.2); an FMG city keeps the map's.
  const elevation = add(
    select<ElevationPreset>(
      "elevationPreset",
      ELEVATION_PRESETS,
      () => s().elevationPreset ?? "flat",
      v => {
        if (v === "flat") delete s().elevationPreset;
        else s().elevationPreset = v;
      }
    )
  );
  const landform = add(
    select<"" | Exclude<TerrainTemplateId, "cells">>(
      "landform",
      ["", "crag", "spur", "escarpment", "meander", "dome", "noise"],
      () => {
        const t = s().terrainField?.template;
        return t && t !== "cells" ? t : "";
      },
      v => {
        if (v) s().terrainField = { template: v };
        else delete s().terrainField;
      },
      v => (v ? v : text("noLandform"))
    )
  );
  // Broad stronghold terrain around a `fort` settlement (ce-meshless-fort-stronghold-terrain.md §6.2).
  const fortTerrainControl = add(
    select<FortTerrainSetting>(
      "fortTerrain",
      FORT_TERRAIN_SETTINGS,
      () => s().fortTerrain ?? "auto",
      v => {
        if (v === "auto") delete s().fortTerrain;
        else s().fortTerrain = v;
      },
      v => text(`fortTerrains.${v}`)
    )
  );
  // How high the stronghold stands (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §13, decision 2).
  const fortReliefControl = add(
    select<FortReliefSetting>(
      "fortRelief",
      FORT_RELIEF_SETTINGS,
      () => s().fortRelief ?? "auto",
      v => {
        if (v === "auto") delete s().fortRelief;
        else s().fortRelief = v;
      },
      v => text(`fortReliefs.${v}`)
    )
  );
  // Heightmap-first Terrain mode controls (`docs/plan/ce-meshless-terrain-mode.md` §6.2).
  const setTerrainGen = (mutate: (tg: NonNullable<GenerationSettings["terrainGeneration"]>) => void) => {
    const next = { ...(s().terrainGeneration ?? {}) };
    mutate(next);
    if (Object.keys(next).length) s().terrainGeneration = next;
    else delete s().terrainGeneration;
  };
  const terrainArchetypeControl = add(
    select<TerrainArchetypeSetting>(
      "terrainArchetype",
      TERRAIN_ARCHETYPE_SETTINGS,
      () => s().terrainGeneration?.archetype ?? "auto",
      v =>
        setTerrainGen(tg => {
          if (v === "auto") delete tg.archetype;
          else tg.archetype = v;
        }),
      v => text(`terrainArchetypes.${v}`)
    )
  );
  terrainArchetypeControl.element.title = text("terrainArchetypeHint");
  const terrainReliefClassControl = add(
    select<TerrainReliefClassSetting>(
      "terrainReliefClass",
      TERRAIN_RELIEF_CLASS_SETTINGS,
      () => s().terrainGeneration?.reliefClass ?? "auto",
      v =>
        setTerrainGen(tg => {
          if (v === "auto") delete tg.reliefClass;
          else tg.reliefClass = v;
        }),
      v => text(`terrainReliefClasses.${v}`)
    )
  );
  terrainReliefClassControl.element.title = text("terrainReliefClassHint");
  const terrainWaterPresetControl = add(
    select<TerrainWaterPreset>(
      "terrainWaterPreset",
      TERRAIN_WATER_PRESETS,
      () => s().terrainGeneration?.waterPreset ?? "auto",
      v =>
        setTerrainGen(tg => {
          if (v === "auto") delete tg.waterPreset;
          else tg.waterPreset = v;
        }),
      v => text(`terrainWaterPresets.${v}`)
    )
  );
  const terrainNumberControl = (
    key: "terrainMeanderStrength" | "terrainRiverWidthScale" | "terrainErosionStrength",
    field: "meanderStrength" | "riverWidthScale" | "erosionStrength",
    min: number,
    max: number,
    step: number,
    fallback: number
  ) => {
    const inputEl = document.createElement("input");
    inputEl.type = "number";
    inputEl.min = String(min);
    inputEl.max = String(max);
    inputEl.step = String(step);
    inputEl.dataset.citySetting = key;
    const readVal = () => String(s().terrainGeneration?.[field] ?? fallback);
    inputEl.value = readVal();
    scope.listen(inputEl, "change", () => {
      const n = Number(inputEl.value);
      const clamped = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
      setTerrainGen(tg => {
        if (Math.abs(clamped - fallback) < 1e-6) delete tg[field];
        else tg[field] = clamped;
      });
      inputEl.value = readVal();
      changed();
    });
    row(key, inputEl);
    return add({ element: inputEl, sync: () => (inputEl.value = readVal()) });
  };
  const terrainMeanderControl = terrainNumberControl("terrainMeanderStrength", "meanderStrength", 0, 1, 0.1, 0.5);
  const terrainRiverWidthControl = terrainNumberControl("terrainRiverWidthScale", "riverWidthScale", 0.5, 2, 0.1, 1);
  const terrainErosionControl = terrainNumberControl("terrainErosionStrength", "erosionStrength", 0, 1, 0.1, 0.5);
  const terrainRotationEl = document.createElement("input");
  terrainRotationEl.type = "number";
  terrainRotationEl.min = "0";
  terrainRotationEl.max = "360";
  terrainRotationEl.step = "5";
  terrainRotationEl.dataset.citySetting = "terrainRotation";
  terrainRotationEl.placeholder = text("auto");
  terrainRotationEl.title = text("terrainRotationHint");
  const readTerrainRot = () =>
    s().terrainGeneration?.rotationDegrees !== undefined ? String(s().terrainGeneration!.rotationDegrees) : "";
  terrainRotationEl.value = readTerrainRot();
  scope.listen(terrainRotationEl, "change", () => {
    const raw = terrainRotationEl.value.trim();
    const n = Number(raw);
    setTerrainGen(tg => {
      if (!raw || !Number.isFinite(n)) delete tg.rotationDegrees;
      else tg.rotationDegrees = ((Math.round(n) % 360) + 360) % 360;
    });
    terrainRotationEl.value = readTerrainRot();
    changed();
  });
  row("terrainRotation", terrainRotationEl);
  const terrainRotationControl = add({
    element: terrainRotationEl,
    sync: () => (terrainRotationEl.value = readTerrainRot())
  });
  const terrainModeControls = [
    terrainArchetypeControl,
    terrainReliefClassControl,
    terrainWaterPresetControl,
    terrainMeanderControl,
    terrainRiverWidthControl,
    terrainErosionControl,
    terrainRotationControl
  ];
  const reliefScale = document.createElement("input");
  reliefScale.type = "number";
  reliefScale.min = String(ELEVATION_RELIEF_MIN);
  reliefScale.max = String(ELEVATION_RELIEF_MAX);
  reliefScale.step = String(ELEVATION_RELIEF_STEP);
  reliefScale.dataset.citySetting = "elevationRelief";
  const reliefValue = () => String(elevationReliefScale(s().elevationRelief));
  reliefScale.value = reliefValue();
  scope.listen(reliefScale, "change", () => {
    const n = elevationReliefScale(Number(reliefScale.value));
    if (n === ELEVATION_RELIEF_MIN) delete s().elevationRelief;
    else s().elevationRelief = n;
    changed();
  });
  row("elevationRelief", reliefScale);
  // The castle's rise the last generation built, and whether the caps held it (plan §5.2).
  const reliefNote = document.createElement("small");
  reliefNote.dataset.fortReliefRise = "";
  reliefNote.style.cssText = "display:block;opacity:0.8";
  reliefScale.parentElement!.append(reliefNote);
  const reliefControl = add({ element: reliefScale, sync: () => (reliefScale.value = reliefValue()) });
  // The compass bearings the approaches of a standalone site come in from (the mesh editor's manual far ends); empty
  // leaves them to the seed. An FMG city keeps its own roads.
  const bearings = document.createElement("input");
  bearings.type = "text";
  bearings.dataset.citySetting = "approachBearings";
  bearings.placeholder = text("auto");
  bearings.title = text("approachBearingsHint");
  const bearingsValue = () =>
    s().streets?.farNode === "manualBearings" ? (s().streets?.manualBearings ?? []).join(", ") : "";
  bearings.value = bearingsValue();
  scope.listen(bearings, "change", () => {
    const values = bearings.value
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
      .filter(Number.isFinite)
      .map(b => ((Math.round(b) % 360) + 360) % 360);
    if (values.length)
      s().streets = {
        avoidSea: true,
        foldSmoothing: true,
        ...s().streets,
        farNode: "manualBearings",
        manualBearings: values
      };
    else delete s().streets;
    bearings.value = bearingsValue();
    changed();
  });
  row("approachBearings", bearings);
  const bearingsControl = add({ element: bearings, sync: () => (bearings.value = bearingsValue()) });
  // The market street and gate wards from each gate's measured cargo: an FMG city's own (P9f).
  const commerce = add(
    check(
      "approachCommerce",
      () => s().approachCommerce === "on",
      v => {
        if (v) s().approachCommerce = "on";
        else delete s().approachCommerce;
      }
    )
  );
  commerce.element.title = text("approachCommerceHint");
  // An FMG city's features are its burg's flags, shown and kept as they are (P9e).
  const featureControls = (["walls", "citadel", "plaza", "temple", "shanty"] as const).map(feature =>
    add(
      check(
        feature,
        () => (s().descriptor ? !!s().descriptor!.burg[feature] : s().config.features[feature] === true),
        v => (s().config = { ...s().config, features: { ...s().config.features, [feature]: v } })
      )
    )
  );
  // An FMG city's waters are its own: one Port toggle for them all, as before the toggles were split.
  const port = add(
    check(
      "port",
      () => (s().descriptor ? !!s().descriptor!.burg.port : s().config.features.port === true),
      v => (s().config = { ...s().config, features: { ...s().config.features, port: v } })
    )
  );
  // A standalone site's port on each water apart: the coast, River 1 and River 2 (any of them, or all three).
  const portCoast = add(
      check(
        "portCoast",
        () => portTargets(s().config).coast,
        v => (s().config = withPortTargets(s().config, { ...portTargets(s().config), coast: v }))
      )
    ),
    portRivers = [0, 1].map(i =>
      add(
        check(
          `portRiver${i + 1}`,
          () => portTargets(s().config).rivers[i],
          v => {
            const targets = portTargets(s().config);
            targets.rivers[i] = v;
            s().config = withPortTargets(s().config, targets);
          }
        )
      )
    );
  add(
    select(
      "wallMaterial",
      ["auto", "stone", "wood"] as const,
      () => s().config.wall.material ?? "auto",
      v => (s().config = { ...s().config, wall: { ...s().config.wall, material: v } }),
      auto
    )
  );
  add(
    select(
      "wallCoast",
      ["auto", "open", "seaWall", "opening"] as const,
      () => s().config.wall.coast,
      v => (s().config = { ...s().config, wall: { ...s().config.wall, coast: v } }),
      auto
    )
  );
  add(
    select(
      "wallShape",
      ["auto", ...VECTOR_WALL_SHAPES] as const,
      () => s().wallShape ?? "auto",
      v => (s().wallShape = v),
      auto
    )
  );
  const sides = document.createElement("input");
  sides.type = "number";
  sides.min = "3";
  sides.max = "12";
  sides.dataset.citySetting = "wallSides";
  sides.placeholder = text("auto");
  sides.value = s().wallSides === undefined ? "" : String(s().wallSides);
  scope.listen(sides, "change", () => {
    const n = Math.round(Number(sides.value));
    if (sides.value === "" || !Number.isFinite(n)) delete s().wallSides;
    else s().wallSides = Math.min(12, Math.max(3, n));
    changed();
  });
  row("wallSides", sides);
  controls.push({
    element: sides,
    sync: () => (sides.value = s().wallSides === undefined ? "" : String(s().wallSides))
  });
  add(
    select(
      "townWallRings",
      ["single", "double"] as const,
      () => s().townWallRings ?? "single",
      v => (s().townWallRings = v)
    )
  );
  // The mesh editor's walled share (P9h-3): with one wall, the part of the town inside it; with two, the old town.
  const share = document.createElement("input");
  share.type = "number";
  share.min = String(MIN_VECTOR_WALL_SHARE * 100);
  share.max = "100";
  share.step = "5";
  share.dataset.citySetting = "walledAreaShare";
  share.placeholder = text("auto");
  const shareOf = () => (s().walledAreaShare === undefined ? "" : String(Math.round(s().walledAreaShare! * 100)));
  share.value = shareOf();
  scope.listen(share, "change", () => {
    const n = Number(share.value);
    if (share.value === "" || !Number.isFinite(n)) delete s().walledAreaShare;
    else s().walledAreaShare = Math.min(1, Math.max(MIN_VECTOR_WALL_SHARE, n / 100));
    changed();
  });
  row("walledAreaShare", share);
  controls.push({ element: share, sync: () => (share.value = shareOf()) });
  // Curtain tower spacing: the towers are laid when the walls are drawn, so a generated city takes it at once.
  const towerSpacing = document.createElement("input");
  towerSpacing.type = "number";
  towerSpacing.min = String(WALL_TOWER_SPACING_RANGE.min);
  towerSpacing.max = String(WALL_TOWER_SPACING_RANGE.max);
  towerSpacing.step = "5";
  towerSpacing.dataset.citySetting = "wallTowerSpacing";
  const towerSpacingOf = () => String(wallTowerSpacingMeters(s().wallTowerSpacingMeters));
  towerSpacing.value = towerSpacingOf();
  scope.listen(towerSpacing, "change", () => {
    const spacing = wallTowerSpacingMeters(towerSpacing.value === "" ? undefined : Number(towerSpacing.value));
    towerSpacing.value = String(spacing);
    if (spacing === DEFAULT_WALL_TOWER_SPACING_METERS) delete s().wallTowerSpacingMeters;
    else s().wallTowerSpacingMeters = spacing;
    const doc = read();
    if (doc.generation && wallTowerSpacingMeters(doc.generation.settings.wallTowerSpacingMeters) !== spacing) {
      const owned = !!doc.urban && matchesVectorUrbanFingerprint(doc, doc.urban.adoptedFingerprint),
        next = structuredClone(doc),
        settings = next.generation!.settings;
      if (spacing === DEFAULT_WALL_TOWER_SPACING_METERS) delete settings.wallTowerSpacingMeters;
      else settings.wallTowerSpacingMeters = spacing;
      if (owned && next.urban) next.urban.adoptedFingerprint = vectorUrbanFingerprint(next);
      commit(next, text("changeWallTowerSpacing"));
    }
    changed();
  });
  row("wallTowerSpacing", towerSpacing);
  controls.push({ element: towerSpacing, sync: () => (towerSpacing.value = towerSpacingOf()) });
  add(
    select(
      "townWallBuildOrder",
      ["outer-first", "inner-first"] as const,
      () => s().townWallBuildOrder ?? "outer-first",
      v => (s().townWallBuildOrder = v)
    )
  );
  add(
    select(
      "innerWallState",
      ["standing", "razed"] as const,
      () => s().innerWallState ?? "standing",
      v => (s().innerWallState = v)
    )
  );
  add(
    check(
      "townMoat",
      () => s().moats?.town === true,
      v => (s().moats = { ...(s().moats ?? {}), town: v })
    )
  );
  // The castle (P9h-1): its siting is read on Generate city; its style also restyles the open city's castle at once,
  // as the mesh editor's castle style does.
  const castleOf = () => s().castle ?? {};
  // An approach the chosen site terrain cannot carry is shown and not offered (docs/plan/ce-meshless-fort-approach-
  // consistency.md §5.1, §12 decision 2): generation would lay another in its place.
  /** Whether the city is a fort laid on natural ground (docs/plan/ce-meshless-natural-fort-terrain.md §8): not one whose
   * terrain is turned off, or chosen by a template. */
  const onNaturalGround = () => {
    const { mode, fortTerrain = "auto", terrainField } = s();
    return (
      mode !== "terrain" &&
      resolveVectorSettlementGroup(s()) === "fort" &&
      fortTerrain !== "off" &&
      (fortTerrain !== "auto" || !terrainField?.template || terrainField.template === "cells")
    );
  };
  const castleApproachControl = () => {
    const control = select(
      "castleApproachMode",
      FORT_APPROACH_MODES,
      () => castleOf().approachMode ?? "auto",
      v => (s().castle = { ...castleOf(), approachMode: v }),
      v => text(`castleApproachModes.${v}`)
    );
    const offer = () => {
      const terrain = onNaturalGround() ? "auto" : (castleOf().siteTerrain ?? "auto"),
        moat = s().moats?.castle === true;
      for (const option of control.element.options) {
        const mode = option.value as (typeof FORT_APPROACH_MODES)[number],
          label = text(`castleApproachModes.${mode}`),
          out =
            mode !== "auto" &&
            (terrain === "auto" ? mode === "barbican-flat" && moat : !fortApproachCompatible(terrain, mode, moat));
        option.disabled = out;
        option.textContent = out ? `${label} (${text("castleApproachUnavailable")})` : label;
      }
    };
    offer();
    return {
      element: control.element,
      sync: () => {
        offer();
        control.sync();
      }
    };
  };
  const castleControls = [
    add(
      select(
        "castlePlacementMode",
        ["auto", "inner-wall", "detached", "outer-wall", "straddling", "interior"] as const,
        () => castleOf().placementMode ?? "auto",
        v => (s().castle = { ...castleOf(), placementMode: v }),
        v => text(`castlePlacementModes.${v}`)
      )
    ),
    add(
      select(
        "castleSiteTerrain",
        ["auto", "natural", "low-hill", "steep-hill", "cliff-crag"] as const,
        () => castleOf().siteTerrain ?? "auto",
        v => (s().castle = { ...castleOf(), siteTerrain: v }),
        v => text(`castleSiteTerrains.${v}`)
      )
    ),
    add(castleApproachControl()),
    add(
      select(
        "castleSize",
        ["auto", "small", "standard", "large"] as const,
        () => castleOf().size ?? "auto",
        v => (s().castle = { ...castleOf(), size: v }),
        v => text(`castleSizes.${v}`)
      )
    ),
    // The form and ground (P9h-2): a classic castle's keep or range, and the platform it stands on.
    add(
      select(
        "castleForm",
        ["auto", "keep-bailey", "courtyard"] as const,
        () => castleOf().form ?? "auto",
        v => (s().castle = { ...castleOf(), form: v }),
        v => text(`castleForms.${v}`)
      )
    ),
    add(
      select(
        "castleGround",
        ["natural", "cliff", "slope"] as const,
        () => castleOf().ground ?? "natural",
        v => (s().castle = { ...castleOf(), ground: v }),
        v => text(`castleGrounds.${v}`)
      )
    ),
    add(
      check(
        "castleMoat",
        () => s().moats?.castle === true,
        v => (s().moats = { ...(s().moats ?? {}), castle: v })
      )
    )
  ];
  const rise = document.createElement("input");
  rise.type = "number";
  rise.min = "0";
  rise.max = String(MAX_CASTLE_RISE_METERS);
  rise.step = "1";
  rise.dataset.citySetting = "castleGroundRise";
  rise.placeholder = text("auto");
  const riseOf = () => (castleOf().groundRiseMeters === undefined ? "" : String(castleOf().groundRiseMeters));
  rise.value = riseOf();
  scope.listen(rise, "change", () => {
    const n = Number(rise.value),
      { groundRiseMeters: _, ...rest } = castleOf();
    s().castle =
      rise.value === "" || !Number.isFinite(n)
        ? rest
        : { ...rest, groundRiseMeters: Math.min(MAX_CASTLE_RISE_METERS, Math.max(0, n)) };
    changed();
  });
  row("castleGroundRise", rise);
  castleControls.push(add({ element: rise, sync: () => (rise.value = riseOf()) }));
  const castleStyle = document.createElement("select");
  castleStyle.dataset.citySetting = "castleStyle";
  for (const value of ["auto", ...Object.keys(CASTLE_STYLE_PROFILES)]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value === "auto" ? text("auto") : CASTLE_STYLE_PROFILES[value as CastleStyle].label;
    castleStyle.append(option);
  }
  const castleStyleOf = () => castleOf().style ?? "auto";
  castleStyle.value = castleStyleOf();
  scope.listen(castleStyle, "change", () => {
    const style = castleStyle.value as CastleStyle | "auto";
    s().castle = { ...castleOf(), style };
    const doc = read(),
      owned = !!doc.urban && matchesVectorUrbanFingerprint(doc, doc.urban.adoptedFingerprint),
      next = restyleVectorCastle(doc, style);
    if (next) {
      if (owned && next.urban) next.urban.adoptedFingerprint = vectorUrbanFingerprint(next);
      commit(next, text("changeCastleStyle"));
    }
    changed();
  });
  row("castleStyle", castleStyle);
  castleControls.push(add({ element: castleStyle, sync: () => (castleStyle.value = castleStyleOf()) }));
  // Facility counts, as the mesh editor's facility panel sets them: read on the next generation (P9i-2).
  const facilityKind = document.createElement("select"),
    facilityCount = document.createElement("input"),
    facilityPlaced = document.createElement("output"),
    facilityRow = document.createElement("span");
  facilityKind.dataset.citySetting = "facilityKind";
  for (const kind of VECTOR_FACILITY_KINDS) {
    const option = document.createElement("option");
    option.value = kind;
    option.textContent = editorText(`cityEditor.messages.${FACILITY_LABELS[kind]}` as EditorMessageKey, {
      value0: ""
    })
      .trim()
      .replace(/^[（(]|[）)]$/g, "");
    facilityKind.append(option);
  }
  facilityCount.type = "number";
  facilityCount.min = "0";
  facilityCount.step = "1";
  facilityCount.dataset.citySetting = "facilityCount";
  facilityCount.placeholder = text("auto");
  facilityCount.title = text("facilityCountHint");
  facilityRow.style.cssText = "display:flex;gap:4px;align-items:center";
  facilityRow.append(facilityKind, facilityCount, facilityPlaced);
  const selectedFacility = () => facilityKind.value as FacilityKind;
  const syncFacility = () => {
    const kind = selectedFacility();
    facilityCount.max = String(kind === "gallows" ? 1 : MAX_FACILITY_COUNT);
    facilityCount.value = s().facilityCounts?.[kind]?.toString() ?? "";
    facilityPlaced.textContent = read().urban
      ? editorText("cityEditor.messages.facilityPlacedCount", { value0: vectorPlacedFacilityCount(read(), kind) })
      : "";
  };
  scope.listen(facilityKind, "change", syncFacility);
  scope.listen(facilityCount, "change", () => {
    const kind = selectedFacility(),
      n = Number(facilityCount.value),
      { [kind]: _, ...rest } = s().facilityCounts ?? {};
    const next =
      facilityCount.value === "" || !Number.isFinite(n)
        ? rest
        : { ...rest, [kind]: Math.max(0, Math.min(kind === "gallows" ? 1 : MAX_FACILITY_COUNT, Math.round(n))) };
    if (Object.keys(next).length) s().facilityCounts = next;
    else delete s().facilityCounts;
    changed();
    syncFacility();
  });
  row("facilityCount", facilityRow);
  add({ element: facilityKind, sync: syncFacility });
  add(
    select(
      "layout",
      ["auto", "organic"] as const,
      () => {
        const current = s().layout ?? s().config.layout ?? "auto";
        return current === "auto" || current === "organic" ? current : "organic";
      },
      v => {
        s().layout = v;
        s().config = { ...s().config, layout: v };
      },
      auto
    )
  );
  const burialControl = add(
    select(
      "burial",
      ["", ...Object.keys(BURIAL_CULTURE_PRESETS)],
      () => s().burialProfile?.id ?? "",
      v => {
        if (v) s().burialProfile = getBurialCulturePreset(v);
        else delete s().burialProfile;
      },
      v => (v ? (BURIAL_CULTURE_PRESETS[v]?.name ?? v) : text("auto"))
    )
  );
  const buildingPatternControl = add(
    select(
      "buildingPattern",
      ["medieval", "legacy"] as const,
      () => s().buildingPattern ?? "medieval",
      v => (s().buildingPattern = v)
    )
  );
  const forestModeControl = add(
    select(
      "forestMode",
      ["legacy", "farmland", "surroundings"] as const,
      () => s().forestSettings?.mode ?? (s().mode === "terrain" ? "surroundings" : "legacy"),
      v => (s().forestSettings = { version: 1, density: s().forestSettings?.density ?? "standard", mode: v })
    )
  );
  const forestDensityControl = add(
    select(
      "forestDensity",
      ["sparse", "standard", "dense"] as const,
      () => s().forestSettings?.density ?? "standard",
      v =>
        (s().forestSettings = {
          version: 1,
          mode: s().forestSettings?.mode ?? (s().mode === "terrain" ? "surroundings" : "legacy"),
          density: v
        })
    )
  );
  // The housing culture changes the look only: it applies to the open city at once and to the next one.
  const culture = document.createElement("select");
  culture.dataset.citySetting = "housingCulture";
  for (const value of ["", ...BUILDING_APPEARANCE_PROFILES]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value ? value : text("auto");
    culture.append(option);
  }
  const cultureOf = () =>
    (input.settings as GenerationSettings & { buildingAppearanceProfile?: string }).buildingAppearanceProfile ??
    vectorHousingCulture(read()) ??
    "";
  culture.value = cultureOf();
  scope.listen(culture, "change", () => {
    const value = culture.value as BuildingAppearanceProfile | "",
      settings = input.settings as GenerationSettings & { buildingAppearanceProfile?: BuildingAppearanceProfile };
    if (value) settings.buildingAppearanceProfile = value;
    else delete settings.buildingAppearanceProfile;
    const doc = read(),
      // A city generated before the culture was display-only carries it in its ownership evidence: re-stamp it.
      owned = !!doc.urban && matchesVectorUrbanFingerprint(doc, doc.urban.adoptedFingerprint),
      requested = { ...(doc.context.requestedSettings ?? { config: structuredClone(settings.config) }) } as NonNullable<
        VectorCityDocument["context"]["requestedSettings"]
      > & { buildingAppearanceProfile?: BuildingAppearanceProfile };
    if (value) requested.buildingAppearanceProfile = value;
    else delete requested.buildingAppearanceProfile;
    doc.context.requestedSettings = requested;
    if (owned && doc.urban) doc.urban.adoptedFingerprint = vectorUrbanFingerprint(doc);
    commit(doc, text("changeHousingCulture"));
    changed();
  });
  row("housingCulture", culture);
  controls.push({ element: culture, sync: () => (culture.value = cultureOf()) });
  // The housing climate and wall finish change the houses' look only, as the culture does: they apply to the open
  // city at once (the mesh editor's appearance controls, P9j-3).
  const looks = (
    key: "buildingAppearanceClimate" | "buildingWallFinish",
    values: readonly string[],
    labels: Record<string, EditorMessageKey>
  ) => {
    const element = document.createElement("select");
    element.dataset.citySetting = key;
    for (const value of ["", ...values]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value ? editorText(labels[value]) : text("auto");
      element.append(option);
    }
    const of = () => (input.settings[key] as string | undefined) ?? "";
    element.value = of();
    scope.listen(element, "change", () => {
      const settings = input.settings as unknown as Record<string, unknown> & Pick<GenerationSettings, "config">;
      if (element.value) settings[key] = element.value;
      else delete settings[key];
      const doc = read(),
        owned = !!doc.urban && matchesVectorUrbanFingerprint(doc, doc.urban.adoptedFingerprint),
        requested = { ...(doc.context.requestedSettings ?? { config: structuredClone(settings.config) }) } as Record<
          string,
          unknown
        >;
      if (element.value) requested[key] = element.value;
      else delete requested[key];
      doc.context.requestedSettings = requested as NonNullable<VectorCityDocument["context"]["requestedSettings"]>;
      if (owned && doc.urban) doc.urban.adoptedFingerprint = vectorUrbanFingerprint(doc);
      commit(doc, text("changeHousingAppearance"));
      changed();
    });
    row(key === "buildingAppearanceClimate" ? "housingClimate" : "housingWalls", element);
    const control = { element, sync: () => (element.value = of()) };
    controls.push(control);
    return control;
  };
  const housingClimateControl = looks("buildingAppearanceClimate", BUILDING_APPEARANCE_CLIMATES, CLIMATE_LABELS);
  const housingWallsControl = looks("buildingWallFinish", BUILDING_WALL_FINISHES, WALL_LABELS);
  // A standalone town's biome, as the mesh editor's biome control sets it; an FMG city keeps its own (P9j-3).
  const biome = add(
    select(
      "biome",
      ["", ...VECTOR_BIOMES.map(b => b.key)],
      () => s().biomeKey ?? "",
      v => {
        if (v) s().biomeKey = v;
        else delete s().biomeKey;
      },
      v => (v ? (VECTOR_BIOMES.find(b => b.key === v)?.label ?? v) : editorText("cityEditor.messages.biomeUnspecified"))
    )
  );
  // Building heights, as the mesh editor's height controls set them: varied storeys by street block or the period's
  // uniform height, and the city's limits (P9j-3). Read on the next generation.
  const buildingHeightsControl = add(
    select(
      "buildingHeights",
      ["varied", "uniform"] as const,
      () => (s().buildingHeightPolicy ? "varied" : "uniform"),
      v => {
        if (v === "varied") s().buildingHeightPolicy = DEFAULT_BUILDING_HEIGHT_POLICY;
        else delete s().buildingHeightPolicy;
      },
      v =>
        editorText(
          v === "varied"
            ? "cityEditor.messages.buildingHeightModeVaried"
            : "cityEditor.messages.buildingHeightModeUniform"
        )
    )
  );
  const limits = buildingHeightLimitControls(scope, s().buildingHeightLimit, "ce-city-height", limit => {
    if (limit) s().buildingHeightLimit = limit;
    else delete s().buildingHeightLimit;
    changed();
  });
  body.append(limits);
  controls.push({
    element: limits,
    sync: () => {
      const limit = s().buildingHeightLimit;
      limits.querySelector<HTMLInputElement>(".ce-city-height-storeys")!.value = String(limit?.maxStoreys ?? "");
      limits.querySelector<HTMLInputElement>(".ce-city-height-meters")!.value = String(limit?.maxHeightMeters ?? "");
    }
  });

  function sync() {
    for (const c of controls) c.sync();
    const fixedSite = linked();
    const isTerrainMode = s().mode === "terrain";
    // The settlement group as generated (plan §4.3 (2)): a fort chosen is its castle whatever the citadel flag.
    const group = resolveVectorSettlementGroup(s()),
      fort = chosenSettlementGroup(s()) === "fort";
    for (const c of [
      periodControl,
      burialControl,
      buildingPatternControl,
      housingClimateControl,
      housingWallsControl,
      buildingHeightsControl,
      commerce,
      portCoast,
      ...portRivers
    ]) {
      (c.element as HTMLInputElement | HTMLSelectElement).disabled = false;
      c.element.title = "";
    }
    for (const c of [
      coast,
      ...rivers,
      elevation,
      landform,
      reliefControl,
      bearingsControl,
      ...featureControls,
      port,
      biome
    ])
      (c.element as HTMLSelectElement).disabled = fixedSite;
    const isFortGroup = group === "fort";
    (fortTerrainControl.element as HTMLSelectElement).disabled = isTerrainMode || !isFortGroup;
    fortTerrainControl.element.title = isTerrainMode
      ? text("terrainModeUnused")
      : isFortGroup
        ? text("fortTerrainHint")
        : text("fortTerrainOnlyForFort");
    const naturalFort = onNaturalGround();
    (reliefControl.element as HTMLInputElement).disabled = isTerrainMode
      ? false
      : naturalFort
        ? false
        : fixedSite || (s().elevationPreset ?? "flat") === "flat";
    (fortReliefControl.element as HTMLSelectElement).disabled = !naturalFort || fixedSite;
    fortReliefControl.element.title = isTerrainMode
      ? text("terrainModeUnused")
      : isFortGroup
        ? text(naturalFort && fixedSite ? "fortReliefFromMap" : "fortReliefHint")
        : text("fortTerrainOnlyForFort");
    const built = naturalFort ? read().context.fortStronghold : undefined;
    reliefNote.hidden = !built;
    reliefNote.textContent = built
      ? built.askedRiseMeters !== undefined
        ? editorText("cityEditor.vector.settings.fortReliefRiseCapped", {
            value0: Math.round(built.castleRiseMeters),
            value1: Math.round(built.askedRiseMeters)
          })
        : editorText("cityEditor.vector.settings.fortReliefRise", { value0: Math.round(built.castleRiseMeters) })
      : "";
    // A river's form is chosen once the river is.
    const count = riverSettings(s().config).length;
    (rivers[1].element as HTMLSelectElement).disabled ||= count < 1;
    (rivers[3].element as HTMLSelectElement).disabled ||= count < 2;
    port.element.parentElement!.hidden = isTerrainMode || !fixedSite;
    commerce.element.parentElement!.hidden = isTerrainMode || !fixedSite;
    for (const c of [portCoast, ...portRivers]) c.element.parentElement!.hidden = isTerrainMode || fixedSite;
    // A port toggle is set on a water the site has; one kept from before a water was removed stays as chosen.
    (portCoast.element as HTMLInputElement).disabled = s().config.coast === "none";
    for (const [i, c] of portRivers.entries()) (c.element as HTMLInputElement).disabled = count <= i;
    // The castle settings are read for a town with its citadel (an FMG city's by its burg's flag), and for a fort.
    const citadel = fort || (s().descriptor ? !!s().descriptor!.burg.citadel : s().config.features.citadel === true);
    for (const c of castleControls) {
      // Natural ground is taken as it lies: no landform or platform is raised for the castle.
      const unused = naturalFort && NATURAL_FORT_UNUSED.has(c.element.dataset.citySetting ?? "");
      (c.element as HTMLSelectElement).disabled = !citadel || unused;
      c.element.title = unused ? text("naturalFortUnused") : "";
    }
    const citadelControl = featureControls[1].element as HTMLInputElement;
    citadelControl.disabled ||= fort;
    citadelControl.title = fort ? text("fortCastle") : "";
    // A roadside village, a fort and a group without a town wall are unwalled whatever their wall settings
    // (ce-meshless-roadside-burgage-village.md §4.3, plan §4.3 (2)).
    const village = s().plotFabric === "burgage-village",
      wallLess = vectorSettlementWallLess(s()),
      // A compound's own engine lays no plaza, parish church or shanty (plan §4.0 (4)).
      compound = usesCompoundEngine(group),
      unused = new Set([...(compound ? COMPOUND_UNUSED : []), ...(wallLess ? WALL_SETTINGS : [])]);
    const roots = options?.tabs ? [options.tabs.basic, options.tabs.terrain, options.tabs.walls] : [body];
    for (const root of roots) {
      for (const element of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-city-setting]")) {
        const key = element.dataset.citySetting ?? "";
        if (WALL_SETTINGS.has(key)) element.disabled = fixedSite && key === "walls";
        if (WALL_SETTINGS.has(key) || COMPOUND_UNUSED.has(key))
          element.title = WALL_HINTS[key] ? text(WALL_HINTS[key]) : "";
        if (!unused.has(key)) continue;
        element.disabled = true;
        element.title = WALL_SETTINGS.has(key)
          ? text(village ? "villageUnwalled" : "groupUnwalled")
          : text("compoundUnused");
      }
    }
    // Terrain-mode vs Settlement-mode control visibility & enablement (§6.2).
    const terrainHintByElement = new Map<HTMLElement, string>([
      [terrainArchetypeControl.element, text("terrainArchetypeHint")],
      [terrainReliefClassControl.element, text("terrainReliefClassHint")],
      [terrainRotationControl.element, text("terrainRotationHint")]
    ]);
    for (const c of terrainModeControls) {
      (c.element as HTMLInputElement | HTMLSelectElement).disabled = !isTerrainMode;
      c.element.parentElement!.hidden = !isTerrainMode;
      c.element.title = isTerrainMode ? (terrainHintByElement.get(c.element) ?? "") : text("terrainOnlyMode");
    }
    for (const c of [coast, ...rivers, elevation, landform, fortTerrainControl, fortReliefControl, bearingsControl]) {
      c.element.parentElement!.hidden = isTerrainMode;
      if (isTerrainMode) {
        (c.element as HTMLInputElement | HTMLSelectElement).disabled = true;
        c.element.title = text("terrainModeUnused");
      }
    }
    for (const c of [
      periodControl,
      burialControl,
      buildingPatternControl,
      housingClimateControl,
      housingWallsControl,
      buildingHeightsControl,
      commerce,
      port,
      portCoast,
      ...portRivers,
      ...featureControls,
      ...castleControls
    ]) {
      if (isTerrainMode) {
        (c.element as HTMLInputElement | HTMLSelectElement).disabled = true;
        c.element.title = text("terrainModeUnused");
      }
    }
    culture.disabled = isTerrainMode;
    culture.title = isTerrainMode ? text("terrainModeUnused") : "";
    (forestModeControl.element as HTMLSelectElement).disabled = false;
    (forestDensityControl.element as HTMLSelectElement).disabled = false;
    if (isTerrainMode) {
      for (const root of roots) {
        for (const el of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-city-setting]")) {
          const key = el.dataset.citySetting ?? "";
          if (WALL_SETTINGS.has(key)) {
            el.disabled = true;
            el.title = text("terrainModeUnused");
          }
        }
      }
      for (const el of limits.querySelectorAll<HTMLInputElement>("input")) {
        el.disabled = true;
        el.title = text("terrainModeUnused");
      }
    } else {
      for (const el of limits.querySelectorAll<HTMLInputElement>("input")) {
        el.disabled = false;
        el.title = "";
      }
    }
    settlementGroup.element.title =
      s().settlementGroup === undefined
        ? editorText("cityEditor.vector.generation.settlementGroupResolved" as EditorMessageKey, {
            value0: editorText(`cityEditor.vector.generation.settlementGroupOptions.${group}` as EditorMessageKey)
          })
        : "";
  }
  if (options?.hideSettlementGroup) {
    settlementGroup.element.parentElement!.hidden = true;
  }
  if (options?.tabs) {
    const TERRAIN_KEYS = new Set([
      "terrainArchetype",
      "terrainReliefClass",
      "terrainWaterPreset",
      "terrainMeanderStrength",
      "terrainRiverWidthScale",
      "terrainErosionStrength",
      "terrainRotation",
      "coast",
      "river1",
      "river1Form",
      "river2",
      "river2Form",
      "elevationPreset",
      "landform",
      "fortTerrain",
      "fortRelief",
      "elevationRelief",
      "approachBearings",
      "forest",
      "forestMode",
      "forestDensity",
      "biome",
      "port",
      "portCoast",
      "portRiver1",
      "portRiver2"
    ]);
    const WALL_CASTLE_KEYS = new Set([
      ...WALL_SETTINGS,
      "citadel",
      "castlePlacement",
      "castleSiteTerrain",
      "castleApproach",
      "castleGroundRise",
      "castleStyle",
      "fortApproach",
      "bastionedTown",
      "bastionOutworks",
      "bastionDitch",
      "bastionStreetPlan",
      "bastionDimensionPolicy"
    ]);
    for (const child of Array.from(body.children)) {
      const setting = child.querySelector<HTMLElement>("[data-city-setting]")?.dataset.citySetting;
      if (setting && TERRAIN_KEYS.has(setting)) options.tabs.terrain.append(child);
      else if (setting && WALL_CASTLE_KEYS.has(setting)) options.tabs.walls.append(child);
      else options.tabs.basic.append(child);
    }
  }
  sync();
  return { refresh: sync };
}
