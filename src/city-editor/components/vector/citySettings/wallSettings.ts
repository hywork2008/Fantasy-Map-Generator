import { MIN_VECTOR_WALL_SHARE, VECTOR_WALL_SHAPES } from "@/city-editor/generators/vector/generation/wallShape";
import {
  DEFAULT_WALL_TOWER_SPACING_METERS,
  WALL_TOWER_SPACING_RANGE,
  wallTowerSpacingMeters
} from "@/city-editor/generators/wallTowerSpacing";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { urbanOwnership } from "./ownership";
import { autoLabel, type SettingFields, settingText as text } from "./settingFields";

/** The settings of the town wall, unused by a roadside village and a group without a town wall. */
export const WALL_SETTINGS = new Set([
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
export const WALL_HINTS: Readonly<Record<string, string>> = {
  walls: "wallsHint",
  walledAreaShare: "walledAreaShareHint",
  wallTowerSpacing: "wallTowerSpacingHint"
};

/** The town wall: its material, shape, share of the town, towers and moat. */
export function addWallFields(fields: SettingFields): void {
  const { s, read, commit, select, check, typed } = fields;
  select(
    "wallMaterial",
    ["auto", "stone", "wood"] as const,
    () => s().config.wall.material ?? "auto",
    v => (s().config = { ...s().config, wall: { ...s().config.wall, material: v } }),
    autoLabel
  );
  select(
    "wallCoast",
    ["auto", "open", "seaWall", "opening"] as const,
    () => s().config.wall.coast,
    v => (s().config = { ...s().config, wall: { ...s().config.wall, coast: v } }),
    autoLabel
  );
  select(
    "wallShape",
    ["auto", ...VECTOR_WALL_SHAPES] as const,
    () => s().wallShape ?? "auto",
    v => (s().wallShape = v),
    autoLabel
  );
  typed(
    "wallSides",
    { min: "3", max: "12", placeholder: text("auto") },
    () => s().wallSides?.toString() ?? "",
    raw => {
      const n = Math.round(Number(raw));
      if (raw === "" || !Number.isFinite(n)) delete s().wallSides;
      else s().wallSides = Math.min(12, Math.max(3, n));
    }
  );
  select(
    "townWallRings",
    ["single", "double"] as const,
    () => s().townWallRings ?? "single",
    v => (s().townWallRings = v)
  );
  // The mesh editor's walled share (P9h-3): with one wall, the part of the town inside it; with two, the old town.
  typed(
    "walledAreaShare",
    { min: String(MIN_VECTOR_WALL_SHARE * 100), max: "100", step: "5", placeholder: text("auto") },
    () => (s().walledAreaShare === undefined ? "" : String(Math.round(s().walledAreaShare! * 100))),
    raw => {
      const n = Number(raw);
      if (raw === "" || !Number.isFinite(n)) delete s().walledAreaShare;
      else s().walledAreaShare = Math.min(1, Math.max(MIN_VECTOR_WALL_SHARE, n / 100));
    }
  );
  // Curtain tower spacing: the towers are laid when the walls are drawn, so a generated city takes it at once.
  typed(
    "wallTowerSpacing",
    { min: String(WALL_TOWER_SPACING_RANGE.min), max: String(WALL_TOWER_SPACING_RANGE.max), step: "5" },
    () => String(wallTowerSpacingMeters(s().wallTowerSpacingMeters)),
    raw => {
      const spacing = wallTowerSpacingMeters(raw === "" ? undefined : Number(raw));
      const store = (settings: Pick<GenerationSettings, "wallTowerSpacingMeters">) => {
        if (spacing === DEFAULT_WALL_TOWER_SPACING_METERS) delete settings.wallTowerSpacingMeters;
        else settings.wallTowerSpacingMeters = spacing;
      };
      store(s());
      const doc = read();
      if (!doc.generation || wallTowerSpacingMeters(doc.generation.settings.wallTowerSpacingMeters) === spacing) return;
      const keepOwnership = urbanOwnership(doc),
        next = structuredClone(doc);
      store(next.generation!.settings);
      keepOwnership(next);
      commit(next, text("changeWallTowerSpacing"));
    },
    { showStored: true }
  );
  select(
    "townWallBuildOrder",
    ["outer-first", "inner-first"] as const,
    () => s().townWallBuildOrder ?? "outer-first",
    v => (s().townWallBuildOrder = v)
  );
  select(
    "innerWallState",
    ["standing", "razed"] as const,
    () => s().innerWallState ?? "standing",
    v => (s().innerWallState = v)
  );
  // The bank and moat of a Japanese town, which has no wall (docs/plan/ce-meshless-japanese-plot-patterns.md §5.8).
  select(
    "sogamae",
    ["auto", "none", "ring"] as const,
    () => s().sogamae ?? "auto",
    v => {
      if (v === "auto") delete s().sogamae;
      else s().sogamae = v;
    },
    value => (value === "auto" ? autoLabel(value) : text(`sogamaeOptions.${value}`))
  );
  check(
    "townMoat",
    () => s().moats?.town === true,
    v => (s().moats = { ...(s().moats ?? {}), town: v })
  );
}
