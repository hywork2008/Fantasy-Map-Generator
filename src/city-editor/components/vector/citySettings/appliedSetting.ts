import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { urbanOwnership } from "./ownership";
import type { SettingFields } from "./settingFields";

type RequestedSettings = NonNullable<VectorCityDocument["context"]["requestedSettings"]>;
type AppliedSetting = "buildingAppearanceProfile" | "buildingAppearanceClimate" | "buildingWallFinish" | "vegetation";

/** The open city with a setting stored in it. Settings are no part of what makes a generated city an edited one. */
export function withStoredSetting(
  doc: VectorCityDocument,
  settings: GenerationSettings,
  store: (settings: Partial<GenerationSettings>) => void
): VectorCityDocument {
  // A city generated before the culture was display-only carries it in its ownership evidence: re-stamp it.
  const keepOwnership = urbanOwnership(doc),
    requested = {
      ...(doc.context.requestedSettings ?? { config: structuredClone(settings.config) })
    } as RequestedSettings;
  store(requested);
  doc.context.requestedSettings = requested;
  keepOwnership(doc);
  return doc;
}

/** Stores a setting that changes the city's look only, for the open city at once and for the next one. */
export function applyToCity(
  { s, read, commit }: SettingFields,
  store: (settings: Partial<GenerationSettings>) => void,
  label: string
): void {
  store(s());
  commit(withStoredSetting(read(), s(), store), label);
}

/** A setting that changes the city's look only (its houses' style, its trees) applies to the open city at once and to
 * the next one (the mesh editor's appearance controls, P9j-3). An empty value leaves the look to the site. */
export function applySetting(fields: SettingFields, key: AppliedSetting, value: string, label: string): void {
  applyToCity(
    fields,
    settings => {
      const looks = settings as Partial<Record<AppliedSetting, string>>;
      if (value) looks[key] = value;
      else delete looks[key];
    },
    label
  );
}
