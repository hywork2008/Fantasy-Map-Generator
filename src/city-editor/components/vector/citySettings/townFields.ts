import { FACILITY_LABELS, type FacilityKind, MAX_FACILITY_COUNT } from "@/city-editor/generators/facilitySettings";
import { treeBiomeForClimate } from "@/city-editor/generators/landscapeVegetation";
import {
  VECTOR_FACILITY_KINDS,
  vectorPlacedFacilityCount
} from "@/city-editor/generators/vector/generation/facilityCounts";
import { vectorLandscapeClimate } from "@/city-editor/generators/vector/generation/forest";
import { growsRegionalFlora } from "@/city-editor/generators/vegetationRegions";
import { BURIAL_CULTURE_PRESETS, getBurialCulturePreset } from "@/data/burialCultures";
import { VEGETATION_REGIONS } from "@/data/vegetationRegions";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import { applySetting } from "./appliedSetting";
import { defaultForestMode } from "./naturalGround";
import { autoLabel, type SettingFields, settingText as text } from "./settingFields";

/** Facility counts, as the mesh editor's facility panel sets them: read on the next generation (P9i-2). */
function addFacilityField({ scope, s, read, changed, add, row }: SettingFields): void {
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
}

/** The regional flora: it redraws the open city's trees at once, and says when the climate keeps the biome's own. */
function addVegetationField(fields: SettingFields): void {
  const { s, read, add, select } = fields,
    note = document.createElement("small");
  const { element } = select(
    "vegetation",
    ["", ...VEGETATION_REGIONS],
    () => s().vegetation ?? "",
    value => applySetting(fields, "vegetation", value, text("changeVegetation")),
    value => text(`vegetationRegions.${value || "biome"}`)
  );
  note.textContent = text("vegetationUnsuited");
  element.parentElement!.append(note);
  add({
    element: note,
    sync: () => {
      const climate = vectorLandscapeClimate(read());
      note.hidden = !s().vegetation || growsRegionalFlora(treeBiomeForClimate(climate), climate.temperatureC);
    }
  });
}

/** The facilities, street layout, burial custom, building pattern and forest. */
export function townFields(fields: SettingFields) {
  const { s, select } = fields;
  addFacilityField(fields);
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
    autoLabel
  );
  const burialControl = select(
    "burial",
    ["", ...Object.keys(BURIAL_CULTURE_PRESETS)],
    () => s().burialProfile?.id ?? "",
    v => {
      if (v) s().burialProfile = getBurialCulturePreset(v);
      else delete s().burialProfile;
    },
    v => (v ? (BURIAL_CULTURE_PRESETS[v]?.name ?? v) : text("auto"))
  );
  const buildingPatternControl = select(
    "buildingPattern",
    ["medieval", "legacy"] as const,
    () => s().buildingPattern ?? "medieval",
    v => (s().buildingPattern = v)
  );
  const forestDensity = () => s().forestSettings?.density ?? s().forestDensity ?? "standard";
  const forestModeControl = select(
    "forestMode",
    ["legacy", "farmland", "surroundings"] as const,
    () => s().forestSettings?.mode ?? defaultForestMode(s()),
    v => {
      s().forestSettings = { version: 1, density: forestDensity(), mode: v };
      delete s().forestDensity;
    }
  );
  const forestDensityControl = select("forestDensity", ["sparse", "standard", "dense"] as const, forestDensity, v => {
    const chosen = s().forestSettings;
    // A mode not chosen stays so: it follows the settlement and its ground, whatever the density.
    if (chosen) s().forestSettings = { ...chosen, density: v };
    else s().forestDensity = v;
  });
  addVegetationField(fields);
  return { burialControl, buildingPatternControl, forestModeControl, forestDensityControl };
}
