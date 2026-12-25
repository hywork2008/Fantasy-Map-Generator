import {
  BUILDING_APPEARANCE_CLIMATES,
  BUILDING_APPEARANCE_PROFILES,
  BUILDING_WALL_FINISHES,
  type BuildingAppearanceProfile
} from "@/buildings/appearance/types";
import { CLIMATE_LABELS, WALL_LABELS } from "@/city-editor/components/buildingAppearanceControls";
import { buildingHeightLimitControls } from "@/city-editor/components/buildingHeightLimitControls";
import { DEFAULT_BUILDING_HEIGHT_POLICY } from "@/city-editor/generators/buildingHeightPolicy";
import { VECTOR_BIOMES, vectorHousingCulture } from "@/city-editor/generators/vector/generation/housingCulture";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import { urbanOwnership } from "./ownership";
import { autoLabel, type SettingFields, settingText as text } from "./settingFields";

type RequestedSettings = NonNullable<VectorCityDocument["context"]["requestedSettings"]>;
type HousingLook = "buildingAppearanceProfile" | "buildingAppearanceClimate" | "buildingWallFinish";

/** The housing's culture, climate and wall finish change its look only: they apply to the open city at once and to the
 * next one (the mesh editor's appearance controls, P9j-3). An empty value leaves the look to the site. */
function applyLook({ s, read, commit }: SettingFields, key: HousingLook, value: string, label: string): void {
  const store = (settings: object) => {
    const looks = settings as Partial<Record<HousingLook, string>>;
    if (value) looks[key] = value;
    else delete looks[key];
  };
  store(s());
  const doc = read(),
    // A city generated before the culture was display-only carries it in its ownership evidence: re-stamp it.
    keepOwnership = urbanOwnership(doc),
    requested: RequestedSettings = {
      ...(doc.context.requestedSettings ?? { config: structuredClone(s().config) })
    } as RequestedSettings;
  store(requested);
  doc.context.requestedSettings = requested;
  keepOwnership(doc);
  commit(doc, label);
}

/** The look of the houses, the town's biome and the heights of its buildings. */
export function housingFields(fields: SettingFields) {
  const { s, scope, body, read, changed, add, select } = fields;
  const cultureControl = select(
    "housingCulture",
    ["", ...BUILDING_APPEARANCE_PROFILES],
    () =>
      (s() as GenerationSettings & { buildingAppearanceProfile?: BuildingAppearanceProfile })
        .buildingAppearanceProfile ??
      vectorHousingCulture(read()) ??
      "",
    value => applyLook(fields, "buildingAppearanceProfile", value, text("changeHousingCulture")),
    autoLabel,
    { resync: false }
  );
  const lookControl = (
    key: "buildingAppearanceClimate" | "buildingWallFinish",
    rowKey: string,
    values: readonly string[],
    labels: Record<string, EditorMessageKey>
  ) =>
    select(
      key,
      ["", ...values],
      () => (s()[key] as string | undefined) ?? "",
      value => applyLook(fields, key, value, text("changeHousingAppearance")),
      value => (value ? editorText(labels[value]) : text("auto")),
      { resync: false, rowKey }
    );
  const housingClimateControl = lookControl(
    "buildingAppearanceClimate",
    "housingClimate",
    BUILDING_APPEARANCE_CLIMATES,
    CLIMATE_LABELS
  );
  const housingWallsControl = lookControl("buildingWallFinish", "housingWalls", BUILDING_WALL_FINISHES, WALL_LABELS);
  // A standalone town's biome, as the mesh editor's biome control sets it; an FMG city keeps its own (P9j-3).
  const biome = select(
    "biome",
    ["", ...VECTOR_BIOMES.map(b => b.key)],
    () => s().biomeKey ?? "",
    v => {
      if (v) s().biomeKey = v;
      else delete s().biomeKey;
    },
    v => (v ? (VECTOR_BIOMES.find(b => b.key === v)?.label ?? v) : editorText("cityEditor.messages.biomeUnspecified"))
  );
  // Building heights, as the mesh editor's height controls set them: varied storeys by street block or the period's
  // uniform height, and the city's limits (P9j-3). Read on the next generation.
  const buildingHeightsControl = select(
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
  );
  const limits = buildingHeightLimitControls(scope, s().buildingHeightLimit, "ce-city-height", limit => {
    if (limit) s().buildingHeightLimit = limit;
    else delete s().buildingHeightLimit;
    changed();
  });
  body.append(limits);
  add({
    element: limits,
    sync: () => {
      const limit = s().buildingHeightLimit;
      limits.querySelector<HTMLInputElement>(".ce-city-height-storeys")!.value = String(limit?.maxStoreys ?? "");
      limits.querySelector<HTMLInputElement>(".ce-city-height-meters")!.value = String(limit?.maxHeightMeters ?? "");
    }
  });
  return {
    cultureControl,
    housingClimateControl,
    housingWallsControl,
    biome,
    buildingHeightsControl,
    limits
  };
}
