import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { urbanOwnership } from "./ownership";
import type { SettingFields } from "./settingFields";

type RequestedSettings = NonNullable<VectorCityDocument["context"]["requestedSettings"]>;
type AppliedSetting = "buildingAppearanceProfile" | "buildingAppearanceClimate" | "buildingWallFinish" | "vegetation";

/** A setting that changes the city's look only (its houses' style, its trees) applies to the open city at once and to
 * the next one (the mesh editor's appearance controls, P9j-3). An empty value leaves the look to the site. */
export function applySetting(
  { s, read, commit }: SettingFields,
  key: AppliedSetting,
  value: string,
  label: string
): void {
  const store = (settings: Partial<GenerationSettings>) => {
    const looks = settings as Partial<Record<AppliedSetting, string>>;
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
