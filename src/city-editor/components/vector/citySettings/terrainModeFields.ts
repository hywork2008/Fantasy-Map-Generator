import type { GenerationSettings } from "@/city-editor/types/generation";
import {
  TERRAIN_ARCHETYPE_SETTINGS,
  TERRAIN_RELIEF_CLASS_SETTINGS,
  TERRAIN_WATER_PRESETS,
  type TerrainArchetypeSetting,
  type TerrainReliefClassSetting,
  type TerrainWaterPreset
} from "@/city-editor/types/generationSettings";
import { type SettingFields, settingText as text } from "./settingFields";

/** The settings of the heightmap-first Terrain mode (docs/plan/ce-meshless-terrain-mode.md §6.2). */
export function terrainModeFields(fields: SettingFields) {
  const { s, select, typed } = fields;
  const setTerrainGen = (mutate: (tg: NonNullable<GenerationSettings["terrainGeneration"]>) => void) => {
    const next = { ...(s().terrainGeneration ?? {}) };
    mutate(next);
    if (Object.keys(next).length) s().terrainGeneration = next;
    else delete s().terrainGeneration;
  };
  const terrainArchetypeControl = select<TerrainArchetypeSetting>(
    "terrainArchetype",
    TERRAIN_ARCHETYPE_SETTINGS,
    () => s().terrainGeneration?.archetype ?? "auto",
    v =>
      setTerrainGen(tg => {
        if (v === "auto") delete tg.archetype;
        else tg.archetype = v;
      }),
    v => text(`terrainArchetypes.${v}`)
  );
  terrainArchetypeControl.element.title = text("terrainArchetypeHint");
  const terrainReliefClassControl = select<TerrainReliefClassSetting>(
    "terrainReliefClass",
    TERRAIN_RELIEF_CLASS_SETTINGS,
    () => s().terrainGeneration?.reliefClass ?? "auto",
    v =>
      setTerrainGen(tg => {
        if (v === "auto") delete tg.reliefClass;
        else tg.reliefClass = v;
      }),
    v => text(`terrainReliefClasses.${v}`)
  );
  terrainReliefClassControl.element.title = text("terrainReliefClassHint");
  const terrainWaterPresetControl = select<TerrainWaterPreset>(
    "terrainWaterPreset",
    TERRAIN_WATER_PRESETS,
    () => s().terrainGeneration?.waterPreset ?? "auto",
    v =>
      setTerrainGen(tg => {
        if (v === "auto") delete tg.waterPreset;
        else tg.waterPreset = v;
      }),
    v => text(`terrainWaterPresets.${v}`)
  );
  const terrainNumberControl = (
    key: "terrainMeanderStrength" | "terrainRiverWidthScale" | "terrainErosionStrength",
    field: "meanderStrength" | "riverWidthScale" | "erosionStrength",
    min: number,
    max: number,
    step: number,
    fallback: number
  ) =>
    typed(
      key,
      { min: String(min), max: String(max), step: String(step) },
      () => String(s().terrainGeneration?.[field] ?? fallback),
      raw => {
        const n = Number(raw);
        const clamped = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
        setTerrainGen(tg => {
          if (Math.abs(clamped - fallback) < 1e-6) delete tg[field];
          else tg[field] = clamped;
        });
      },
      { showStored: true }
    );
  const terrainMeanderControl = terrainNumberControl("terrainMeanderStrength", "meanderStrength", 0, 1, 0.1, 0.5);
  const terrainRiverWidthControl = terrainNumberControl("terrainRiverWidthScale", "riverWidthScale", 0.5, 2, 0.1, 1);
  const terrainErosionControl = terrainNumberControl("terrainErosionStrength", "erosionStrength", 0, 1, 0.1, 0.5);
  const terrainRotationControl = typed(
    "terrainRotation",
    { min: "0", max: "360", step: "5", placeholder: text("auto"), title: text("terrainRotationHint") },
    () => s().terrainGeneration?.rotationDegrees?.toString() ?? "",
    typedAngle => {
      const raw = typedAngle.trim(),
        n = Number(raw);
      setTerrainGen(tg => {
        if (!raw || !Number.isFinite(n)) delete tg.rotationDegrees;
        else tg.rotationDegrees = ((Math.round(n) % 360) + 360) % 360;
      });
    },
    { showStored: true }
  );
  const terrainModeControls = [
    terrainArchetypeControl,
    terrainReliefClassControl,
    terrainWaterPresetControl,
    terrainMeanderControl,
    terrainRiverWidthControl,
    terrainErosionControl,
    terrainRotationControl
  ];
  /** What the controls say while Terrain mode uses them. */
  const terrainHints = new Map<HTMLElement, string>([
    [terrainArchetypeControl.element, text("terrainArchetypeHint")],
    [terrainReliefClassControl.element, text("terrainReliefClassHint")],
    [terrainRotationControl.element, text("terrainRotationHint")]
  ]);
  return { terrainModeControls, terrainHints };
}
