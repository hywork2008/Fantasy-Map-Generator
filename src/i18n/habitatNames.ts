import type { CoastalHabitatDefinition, NearshoreHabitatDefinition } from "@/types/coastalHabitat";
import i18n from "./index";

type HabitatDefinition = CoastalHabitatDefinition | NearshoreHabitatDefinition;

/** Localized name of a coastal or nearshore habitat (`src/data/coastalHabitatCatalog.ts`). */
export function getHabitatLabel(def: HabitatDefinition): string {
  return i18n.t(`habitats.${def.key}.label`, { defaultValue: def.label });
}

/** Localized content hint of a habitat (what lives and is harvested there). */
export function getHabitatHint(def: HabitatDefinition): string {
  return i18n.t(`habitats.${def.key}.hint`, { defaultValue: def.contentHint });
}
