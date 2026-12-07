import type { GeneratedNameSection } from "@/simulation/viewPort";
import i18n from "./index";

/**
 * Names the generators write into the world in English (docs/plan/fmg-hardcoded-text-i18n.md §6 1).
 * Each section of `formNames` lists the generator's English under a key; a name is translated on
 * display only when it equals one of them, so a name the user wrote or renamed is shown as written
 * and the saved world never changes.
 */
export type { GeneratedNameSection };

const keysByEnglish = new Map<GeneratedNameSection, Map<string, string>>();

function keyFor(section: GeneratedNameSection, english: string): string | undefined {
  let keys = keysByEnglish.get(section);
  if (!keys) {
    const entries = (i18n.getResource("en", "translation", `formNames.${section}`) ?? {}) as Record<string, string>;
    keys = new Map(Object.entries(entries).map(([key, value]) => [value, key]));
    keysByEnglish.set(section, keys);
  }
  return keys.get(english);
}

/** The name in the display language when it is the generator's English, otherwise the name as written. */
export function translateGeneratedName(section: GeneratedNameSection, name: string | undefined | null): string {
  if (!name) return name ?? "";
  const key = keyFor(section, name);
  return key ? i18n.t(`formNames.${section}.${key}`) : name;
}

/** State government form (`State.form`, "Monarchy"). */
export const getStateFormLabel = (form: string | undefined | null) => translateGeneratedName("stateGroups", form);
/** State form name (`State.formName`, "Grand Duchy"). */
export const getStateFormNameLabel = (formName: string | undefined | null) => translateGeneratedName("state", formName);
/** Province form name (`Province.formName`, "County"). */
export const getProvinceFormNameLabel = (formName: string | undefined | null) =>
  translateGeneratedName("province", formName);
/** Religion type (`Religion.type`, "Organized"). */
export const getReligionTypeLabel = (type: string | undefined | null) => translateGeneratedName("religionTypes", type);
/** Religion form (`Religion.form`, "Monotheism"). */
export const getReligionFormLabel = (form: string | undefined | null) => translateGeneratedName("religionForms", form);
/** Culture type (`Culture.type`, "Highland"). */
export const getCultureTypeLabel = (type: string | undefined | null) => translateGeneratedName("cultureTypes", type);
/** Biome name (`biomesData.name[i]`, "Hot desert"). */
export const getBiomeNameLabel = (name: string | undefined | null) => translateGeneratedName("biomes", name);
/** Burg group (`Burg.group`, "trading_post"). */
export const getBurgGroupLabel = (group: string | undefined | null) => translateGeneratedName("burgGroups", group);
/** Route group (`Route.group`, "searoutes"). */
export const getRouteGroupLabel = (group: string | undefined | null) => translateGeneratedName("routeGroups", group);
/** River type (`River.type`, "Creek"). */
export const getRiverTypeLabel = (type: string | undefined | null) => translateGeneratedName("riverTypes", type);
/** A river's name with its type ("Avon Creek"), in the display language's order. */
export function getRiverNameLabel(river: { name?: string; type?: string } | undefined | null): string {
  if (!river) return "";
  const type = getRiverTypeLabel(river.type);
  if (!type) return river.name ?? "";
  return i18n.t("formNames.riverName", { name: river.name ?? "", type });
}
