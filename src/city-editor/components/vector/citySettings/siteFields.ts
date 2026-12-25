import {
  ELEVATION_PRESETS,
  ELEVATION_RELIEF_MAX,
  ELEVATION_RELIEF_MIN,
  ELEVATION_RELIEF_STEP,
  elevationReliefScale
} from "@/city-editor/generators/elevationPreset";
import {
  portTargets,
  RIVER_FORMS,
  RIVER_PLACEMENTS,
  riverConfig,
  riverSettings,
  withPortTargets
} from "@/city-editor/generators/site/siteConfig";
import { SETTLEMENT_GROUPS } from "@/city-editor/generators/vector/generation/settlementGroup";
import type { CoastShape, RiverForm, RiverPlacement, RiverSetting } from "@/city-editor/types/contracts/siteConfig";
import {
  type ElevationPreset,
  FORT_RELIEF_SETTINGS,
  FORT_TERRAIN_SETTINGS,
  type FortReliefSetting,
  type FortTerrainSetting,
  type SettlementGroup
} from "@/city-editor/types/generationSettings";
import type { TerrainTemplateId } from "@/city-editor/types/terrain";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";
import { type SettingFields, settingText as text } from "./settingFields";

/** The period and the kind of settlement. */
export function periodAndGroupFields(fields: SettingFields) {
  const { s, select } = fields;
  const periodControl = select(
    "historicalPeriod",
    HISTORICAL_PERIODS,
    () => s().historicalPeriod ?? "ageOfExploration",
    v => (s().historicalPeriod = v)
  );
  // The settlement group generated, shared with the generation panel (docs/plan/ce-meshless-burg-group-generation.md
  // D3): an FMG city's too, to try another reading of its burg; its burg's own group is never changed.
  const settlementGroup = select<SettlementGroup>(
    "settlementGroup",
    SETTLEMENT_GROUPS,
    () => s().settlementGroup ?? "auto",
    v => {
      if (v === "auto") delete s().settlementGroup;
      else s().settlementGroup = v;
    },
    v => editorText(`cityEditor.vector.generation.settlementGroupOptions.${v}` as EditorMessageKey)
  );
  return { periodControl, settlementGroup };
}

/** The coast, rivers, relief and landform of a standalone site, and the ground of a fort. */
export function siteFields(fields: SettingFields) {
  const { s, select } = fields;
  // Geography: a standalone site only; an FMG city keeps its own coast and rivers.
  const coast = select<CoastShape>(
    "coast",
    ["none", "straight", "bay", "cape"],
    () => s().config.coast,
    v => (s().config = withPortTargets({ ...s().config, coast: v }))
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
  const rivers = [placementAt(0), formAt(0), placementAt(1), formAt(1)];
  // Natural relief of a standalone site (docs/plan/ce-meshless-natural-relief.md §6.2); an FMG city keeps the map's.
  const elevation = select<ElevationPreset>(
    "elevationPreset",
    ELEVATION_PRESETS,
    () => s().elevationPreset ?? "flat",
    v => {
      if (v === "flat") delete s().elevationPreset;
      else s().elevationPreset = v;
    }
  );
  const landform = select<"" | Exclude<TerrainTemplateId, "cells">>(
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
  );
  // Broad stronghold terrain around a `fort` settlement (ce-meshless-fort-stronghold-terrain.md §6.2).
  const fortTerrainControl = select<FortTerrainSetting>(
    "fortTerrain",
    FORT_TERRAIN_SETTINGS,
    () => s().fortTerrain ?? "auto",
    v => {
      if (v === "auto") delete s().fortTerrain;
      else s().fortTerrain = v;
    },
    v => text(`fortTerrains.${v}`)
  );
  // How high the stronghold stands (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §13, decision 2).
  const fortReliefControl = select<FortReliefSetting>(
    "fortRelief",
    FORT_RELIEF_SETTINGS,
    () => s().fortRelief ?? "auto",
    v => {
      if (v === "auto") delete s().fortRelief;
      else s().fortRelief = v;
    },
    v => text(`fortReliefs.${v}`)
  );
  return { coast, rivers, elevation, landform, fortTerrainControl, fortReliefControl };
}

/** How steep the relief is, where the approaches come in, and an FMG city's trade along them. */
export function approachFields(fields: SettingFields) {
  const { s, typed, check } = fields;
  const reliefControl = typed(
    "elevationRelief",
    { min: String(ELEVATION_RELIEF_MIN), max: String(ELEVATION_RELIEF_MAX), step: String(ELEVATION_RELIEF_STEP) },
    () => String(elevationReliefScale(s().elevationRelief)),
    raw => {
      const n = elevationReliefScale(Number(raw));
      if (n === ELEVATION_RELIEF_MIN) delete s().elevationRelief;
      else s().elevationRelief = n;
    }
  );
  // The castle's rise the last generation built, and whether the caps held it (plan §5.2).
  const reliefNote = document.createElement("small");
  reliefNote.dataset.fortReliefRise = "";
  reliefNote.style.cssText = "display:block;opacity:0.8";
  reliefControl.element.parentElement!.append(reliefNote);
  // The compass bearings the approaches of a standalone site come in from (the mesh editor's manual far ends); empty
  // leaves them to the seed. An FMG city keeps its own roads.
  const bearingsControl = typed(
    "approachBearings",
    { type: "text", placeholder: text("auto"), title: text("approachBearingsHint") },
    () => (s().streets?.farNode === "manualBearings" ? (s().streets?.manualBearings ?? []).join(", ") : ""),
    raw => {
      const values = raw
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
    },
    { showStored: true }
  );
  // The market street and gate wards from each gate's measured cargo: an FMG city's own (P9f).
  const commerce = check(
    "approachCommerce",
    () => s().approachCommerce === "on",
    v => {
      if (v) s().approachCommerce = "on";
      else delete s().approachCommerce;
    }
  );
  commerce.element.title = text("approachCommerceHint");
  return { reliefControl, reliefNote, bearingsControl, commerce };
}

/** The town's features and its ports. */
export function featureFields(fields: SettingFields) {
  const { s, check } = fields;
  // An FMG city's features are its burg's flags, shown and kept as they are (P9e).
  const featureControls = (["walls", "citadel", "plaza", "temple", "shanty"] as const).map(feature =>
    check(
      feature,
      () => (s().descriptor ? !!s().descriptor!.burg[feature] : s().config.features[feature] === true),
      v => (s().config = { ...s().config, features: { ...s().config.features, [feature]: v } })
    )
  );
  // An FMG city's waters are its own: one Port toggle for them all, as before the toggles were split.
  const port = check(
    "port",
    () => (s().descriptor ? !!s().descriptor!.burg.port : s().config.features.port === true),
    v => (s().config = { ...s().config, features: { ...s().config.features, port: v } })
  );
  // A standalone site's port on each water apart: the coast, River 1 and River 2 (any of them, or all three).
  const portCoast = check(
      "portCoast",
      () => portTargets(s().config).coast,
      v => (s().config = withPortTargets(s().config, { ...portTargets(s().config), coast: v }))
    ),
    portRivers = [0, 1].map(i =>
      check(
        `portRiver${i + 1}`,
        () => portTargets(s().config).rivers[i],
        v => {
          const targets = portTargets(s().config);
          targets.rivers[i] = v;
          s().config = withPortTargets(s().config, targets);
        }
      )
    );
  return { featureControls, port, portCoast, portRivers };
}
