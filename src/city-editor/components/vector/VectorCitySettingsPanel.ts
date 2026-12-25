import type { VectorEditorGenerationInput } from "@/city-editor/generators/vector/generation/editorInput";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { castleFields } from "./citySettings/castleFields";
import { housingFields } from "./citySettings/housingFields";
import { type SettingControls, settingHints, updateSettingAvailability } from "./citySettings/settingAvailability";
import { createSettingFields, settingText } from "./citySettings/settingFields";
import { arrangeSettingTabs, type SettingTabs } from "./citySettings/settingTabs";
import { approachFields, featureFields, periodAndGroupFields, siteFields } from "./citySettings/siteFields";
import { terrainModeFields } from "./citySettings/terrainModeFields";
import { townFields } from "./citySettings/townFields";
import { addWallFields } from "./citySettings/wallSettings";

/**
 * The city settings of the meshless editor: the generation settings it reads on Generate city (site, features,
 * walls, layout, period, burial, buildings, forest) and the housing culture, set here without the mesh editor's
 * panels. The settings are the editor input's, edited in place; the housing culture applies to the open city at
 * once, as it only changes the look of its houses, towers and gates.
 */
export function createVectorCitySettingsPanel(
  scope: EditorLifetime,
  parent: HTMLElement,
  input: VectorEditorGenerationInput,
  read: () => VectorCityDocument,
  commit: (doc: VectorCityDocument, label: string) => void,
  changed: () => void,
  options?: { hideSettlementGroup?: boolean; tabs?: SettingTabs }
) {
  const details = document.createElement("details"),
    summary = document.createElement("summary"),
    body = document.createElement("div");
  details.dataset.vectorCitySettings = "";
  summary.textContent = settingText("title");
  body.style.cssText = "display:flex;flex-direction:column;gap:6px;margin:10px 0";
  details.append(summary, body);
  if (!options?.tabs) parent.append(details);

  const roots = options?.tabs ? [options.tabs.basic, options.tabs.terrain, options.tabs.walls] : [body];
  const sync = () => {
    fields.syncControls();
    updateSettingAvailability(controls, input.settings, read(), roots, hints);
  };
  const fields = createSettingFields({ scope, input, body, read, commit, changed, sync });
  const controls = buildSettingControls(fields);
  if (options?.hideSettlementGroup) controls.settlementGroup.element.parentElement!.hidden = true;
  if (options?.tabs) arrangeSettingTabs(body, options.tabs);
  const hints = settingHints(controls, roots);
  sync();
  return { refresh: sync };
}

/** Lays the rows of the panel. The order here is the order on the page. */
function buildSettingControls(fields: ReturnType<typeof createSettingFields>): SettingControls {
  const general = periodAndGroupFields(fields);
  const site = siteFields(fields);
  const terrainMode = terrainModeFields(fields);
  const approach = approachFields(fields);
  const features = featureFields(fields);
  addWallFields(fields);
  const castleControls = castleFields(fields);
  const town = townFields(fields);
  const housing = housingFields(fields);
  return { ...general, ...site, ...terrainMode, ...approach, ...features, castleControls, ...town, ...housing };
}
