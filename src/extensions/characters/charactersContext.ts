import { mapSetting } from "@/extensions/hostCore";
import { bindRaceService } from "@/extensions/hostRaces";
import { canRemoveCharacterFinance, preserveCharacterFinance, synchronizeCharacterFinance } from "./financialLifecycle";
import { isReferenceEvaluation } from "./reference/evaluation";
import { flushReference, readReference } from "./reference/model";
import { operationalCharacters } from "./reference/operational";

/**
 * Module-level context holder for the characters extension.
 * Populated once by init(api) in index.ts; read by all characters sub-modules.
 *
 * This avoids direct host imports in sub-modules, which would create separate
 * module instances when the extension is loaded via a blob URL.
 */

import { simEvents } from "@/simulation/events";
import { readStoredOption, removeStoredOption, writeStoredOption } from "@/state/optionLocks";
import type { ExtensionAPI, SimulationExtensionAPI } from "@/types/extension-api";
import type { Race } from "@/types/models";
import { ck3Preset, dnd5ePreset } from "./abilityPresets";
import type { AbilityPreset, Character } from "./characterTypes";
import { raceCatalog } from "./data/raceCatalog";
import { isLichRaceKey } from "./lichPolicy";
import {
  buildLoadoutGoodsCatalog,
  FALLBACK_LOADOUT_GOOD_IDS,
  type LoadoutGoodsCatalog,
  type NamedGoodRef
} from "./loadoutSeed";
import { isBoundServitorRaceKey } from "./raceBoundServitors";

let _api: SimulationExtensionAPI | null = null;

/** Ability-score preset registry — module-level (not per-map state), pre-seeded with the built-ins. */
const _presets = new Map<string, AbilityPreset>([
  [ck3Preset.id, ck3Preset],
  [dnd5ePreset.id, dnd5ePreset]
]);

const DEFAULT_ABILITY_PRESET_ID = ck3Preset.id;
let _fallbackAbilityPresetId = DEFAULT_ABILITY_PRESET_ID;
const DEFAULT_ALLOWED_CHARACTER_RACE_KEYS = raceCatalog.filter(race => race.key !== "unknown").map(race => race.key);

function resolveInitialAllowedRaceKeys(): string[] {
  try {
    {
      const raw = readStoredOption("allowedRaceKeys");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const storedSet = new Set(parsed as unknown[]);
          const valid = DEFAULT_ALLOWED_CHARACTER_RACE_KEYS.filter(key => storedSet.has(key));
          const newCatalogKeys = DEFAULT_ALLOWED_CHARACTER_RACE_KEYS.filter(key => !storedSet.has(key));
          const merged = [...valid, ...newCatalogKeys];
          if (merged.length > 0) return merged;
        }
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return [...DEFAULT_ALLOWED_CHARACTER_RACE_KEYS];
}

let _fallbackAllowedCharacterRaceKeys = resolveInitialAllowedRaceKeys();

export function initCharactersContext(api: SimulationExtensionAPI): void {
  if (api.races) bindRaceService(api.races);
  _api = api;
  const slice = api.simulationContext?.extensions?.characters as Record<string, unknown> | undefined;
  if (slice && Array.isArray(slice.allowedRaceKeys)) {
    const selected = new Set(slice.allowedRaceKeys.filter((key): key is string => typeof key === "string"));
    const valid = DEFAULT_ALLOWED_CHARACTER_RACE_KEYS.filter(key => selected.has(key));
    if (valid.length) {
      _fallbackAllowedCharacterRaceKeys = valid;
    }
  } else if (slice && !slice.allowedRaceKeys) {
    slice.allowedRaceKeys = [..._fallbackAllowedCharacterRaceKeys];
  }
}

export function clearCharactersContext(): void {
  _viewApi = null;
  _api = null;
  _fallbackAllowedCharacterRaceKeys = [...DEFAULT_ALLOWED_CHARACTER_RACE_KEYS];
  try {
    removeStoredOption("allowedRaceKeys");
  } catch {
    // Ignore
  }
}

/** Supports cross-extension callers (e.g. Economy's ruler household stipend) that must degrade gracefully when Characters is disabled, instead of hitting getApi()'s throw. */
export function hasCharactersContext(): boolean {
  return _api !== null;
}

/** Production maps use role counts instead of eagerly creating individual staff. */
export function isOnDemandRosterEnabled(): boolean {
  return !isReferenceEvaluation() && Boolean(_api?.simulationContext?.extensions);
}

/**
 * The full browser API, bound by the UI entry (index) after the simulation entry has set the
 * context. Only UI code (controllers, renderers, dialogs) may use it; the simulation core never
 * does, so it runs without a view (docs/plan/simulation-core-separation.md §7).
 */
let _viewApi: ExtensionAPI | null = null;

export function bindCharactersView(api: ExtensionAPI | null): void {
  _viewApi = api;
}

export function getViewApi(): ExtensionAPI {
  if (!_viewApi) throw new Error("[characters] View API not bound — the UI entry has not run");
  return _viewApi;
}

/** The view API when a UI is attached, otherwise null (headless runs, isolated tests). */
export function getOptionalViewApi(): ExtensionAPI | null {
  return _viewApi;
}

export function getApi(): SimulationExtensionAPI {
  if (!_api) throw new Error("[characters] Extension context not initialized — call init(api) first");
  return _api;
}

export function getWorldContext() {
  return getApi().worldContext;
}

/** The map's culture set (docs/plan/options-sections.md O2); the request only before a world is bound. */
export function getMapCulturesSet(): string {
  return mapSetting("culturesSet", _api?.worldContext);
}

/**
 * Live simulation year. Falls back to generation options only when a minimal
 * test double omits simulationContext.
 */
export function getCurrentYear(): number {
  const year = _api?.simulationContext?.currentYear;
  if (typeof year === "number" && Number.isFinite(year)) return year;
  return Number(getWorldContext().options.year) || 1000;
}

/** Characters owns this namespaced simulation slice; pack.characters is compatibility-only. */
export function getCharacters(): Character[] {
  const simulation = getApi().simulationContext;
  // Isolated generator tests intentionally provide a minimal SimulationExtensionAPI.
  // Production initialization always provides SimulationContext.extensions.
  if (!simulation?.extensions) {
    const pack = getWorldContext().pack;
    if (!pack.characters) pack.characters = [];
    return synchronizeCharacterFinance(pack.characters);
  }
  const extensions = simulation.extensions;
  let slice = extensions.characters;
  if (!slice) {
    slice = {};
    extensions.characters = slice;
  }
  const characters = slice.characters;
  if (Array.isArray(characters)) return synchronizeCharacterFinance(characters as Character[]);
  const next: Character[] = [];
  slice.characters = next;
  return next;
}

/**
 * The Characters a simulation read sees, without binding any of them to cash or updating them: for a read
 * that only observes (the settlement report's balances), which must not change the world it records.
 */
export function peekSimulationCharacters(): Character[] {
  const visible = getCharacters();
  const simulation = _api?.simulationContext;
  if (!simulation?.extensions || !readReference(simulation)) return visible;
  return operationalCharacters(simulation, visible, { synchronize: false });
}

/** Simulation reads include dormant master candidates; views keep using getCharacters(). */
export function getSimulationCharacters(): Character[] {
  const visible = getCharacters();
  const simulation = _api?.simulationContext;
  if (!simulation?.extensions || !readReference(simulation)) return visible;
  const people = operationalCharacters(simulation, visible);
  const roster = simulation.extensions.characters?.roster as import("./roster/types").WorldRoster | undefined;
  if (roster) {
    const modes = new Map(roster.slots.filter(s => s.referenceId !== undefined).map(s => [s.referenceId, s.mode]));
    for (const person of people) if (modes.has(person.i)) person.rosterMode = modes.get(person.i);
  }
  return synchronizeCharacterFinance(people);
}

/**
 * Replaces the Character list. `dropUnbackedWealth`: without Economy the removed Characters' wealth (no one's money)
 * leaves with them; with Economy their money must already be settled.
 */
export function replaceCharacters(characters: Character[], dropUnbackedWealth = false): void {
  const survivors = new Set(characters);
  const removed = getCharacters().filter(character => !survivors.has(character));
  if (removed.some(character => !canRemoveCharacterFinance(character, dropUnbackedWealth)))
    throw Error("Transfer unresolved assets before removing character details");
  if (_api?.simulationContext?.extensions) flushReference(_api.simulationContext);
  for (const character of removed) preserveCharacterFinance(character, dropUnbackedWealth);
  const simulation = getApi().simulationContext;
  if (!simulation?.extensions) {
    getWorldContext().pack.characters = characters;
    return;
  }
  simulation.extensions.characters ??= {};
  simulation.extensions.characters.nextCharacterId = Math.max(
    Number(simulation.extensions.characters.nextCharacterId) || 1,
    removed.reduce((next, c) => Math.max(next, c.i + 1), 1)
  );
  simulation.extensions.characters.characters = characters;
}

/** Drops every dynasty record; used when the roster is rebuilt from scratch. */
export function clearDynasties(): void {
  getWorldContext().pack.dynasties = [];
}

/** Registers an additional ability-score preset (e.g. a future NPC extension's own stat block). */
export function registerAbilityPreset(preset: AbilityPreset): void {
  _presets.set(preset.id, preset);
}

export function getAbilityPreset(id: string): AbilityPreset | undefined {
  return _presets.get(id);
}

export function listAbilityPresets(): AbilityPreset[] {
  return Array.from(_presets.values());
}

/** Extension-wide ability system used for newly created characters and character UI. */
export function getSelectedAbilityPresetId(): string {
  if (!_api) return _fallbackAbilityPresetId;
  const slice = getApi().simulationContext?.extensions?.characters as Record<string, unknown> | undefined;
  const stored = slice?.abilityPresetId;
  if (typeof stored === "string" && _presets.has(stored)) return stored;
  return _fallbackAbilityPresetId;
}

export function getSelectedAbilityPreset(): AbilityPreset {
  return getAbilityPreset(getSelectedAbilityPresetId()) ?? ck3Preset;
}

/**
 * Set the single ability system for the Characters extension. Existing characters
 * keep their stored profiles; all Characters views immediately use the new schema.
 */
export function setSelectedAbilityPresetId(id: string): boolean {
  if (!_presets.has(id)) return false;
  _fallbackAbilityPresetId = id;
  const extensions = getApi().simulationContext?.extensions;
  if (extensions) {
    let slice = extensions.characters;
    if (!slice) {
      slice = {};
      extensions.characters = slice;
    }
    const settings = slice as Record<string, unknown>;
    settings.abilityPresetId = id;
  }
  return true;
}

/**
 * The allowed-race roster is world-scoped: once a world has a Characters slice, it keeps its own
 * roster in the .fmg. A world without one (new map, archive saved before the roster was stored)
 * adopts the current browser roster once, so later browser changes elsewhere cannot alter it
 * (docs/plan/simulation-core-separation.md §18).
 */
function materializeAllowedRaceKeys(slice: Record<string, unknown> | undefined): void {
  if (slice && !Array.isArray(slice.allowedRaceKeys)) slice.allowedRaceKeys = [..._fallbackAllowedCharacterRaceKeys];
}

function materializeLiveAllowedRaceKeys(): void {
  if (!_api) return;
  materializeAllowedRaceKeys(getApi().simulationContext?.extensions?.characters as Record<string, unknown> | undefined);
}

simEvents.addEventListener("fmg:world-loaded", materializeLiveAllowedRaceKeys);
simEvents.addEventListener("fmg:generate-post-core", materializeLiveAllowedRaceKeys);

/** Race keys that may be selected for new characters or generated for new NPCs. */
export function getAllowedCharacterRaceKeys(): readonly string[] {
  if (!_api) return _fallbackAllowedCharacterRaceKeys;
  const slice = getApi().simulationContext?.extensions?.characters as Record<string, unknown> | undefined;
  materializeAllowedRaceKeys(slice);
  const stored = slice?.allowedRaceKeys;
  if (!Array.isArray(stored)) return _fallbackAllowedCharacterRaceKeys;

  const selected = new Set(stored.filter((key): key is string => typeof key === "string"));
  const valid = DEFAULT_ALLOWED_CHARACTER_RACE_KEYS.filter(key => selected.has(key));
  return valid.length ? valid : _fallbackAllowedCharacterRaceKeys;
}

/** Persist the extension-wide race roster. At least one playable race must remain enabled. */
export function setAllowedCharacterRaceKeys(keys: Iterable<string>, persist = true): boolean {
  const selected = new Set(keys);
  const valid = DEFAULT_ALLOWED_CHARACTER_RACE_KEYS.filter(key => selected.has(key));
  if (!valid.length) return false;

  _fallbackAllowedCharacterRaceKeys = valid;
  const extensions = _api?.simulationContext?.extensions;
  if (extensions) {
    let slice = extensions.characters;
    if (!slice) {
      slice = {};
      extensions.characters = slice;
    }
    slice.allowedRaceKeys = [...valid];
  }

  if (persist) {
    try {
      writeStoredOption("allowedRaceKeys", JSON.stringify(valid));
      simEvents.dispatchEvent(new CustomEvent("fmg:lock-changed", { detail: { id: "allowedRaceKeys", locked: true } }));
    } catch {
      // Ignore storage errors in restricted environments
    }
  }
  return true;
}

/** Whether a race is enabled for new character creation and NPC appearance. Lich is strictly excluded from the general pool. */
export function isCharacterRaceAllowed(race: Pick<Race, "key"> | undefined): boolean {
  return race !== undefined && race.key !== "lich" && getAllowedCharacterRaceKeys().includes(race.key);
}

/** Filter live map races to the extension-wide character roster. Lich is strictly a state ruler and excluded from the general pool. */
export function filterAllowedCharacterRaces(races: readonly Race[]): Race[] {
  const allowed = new Set(getAllowedCharacterRaceKeys());
  return races.filter(race => race.i > 0 && !race.removed && allowed.has(race.key) && !isLichRaceKey(race.key));
}

/**
 * Keep all generated characters inside the configured roster. When the requested race isn't
 * allowed, substitute uniformly at random among *all* other currently-enabled live races —
 * including human, with no special preference for it.
 *
 * Deliberately not "prefer human when enabled": human is virtually always left enabled (it's
 * the default core race), so a hard human-first rule would mean every disallowed race's
 * characters collapse onto human alone and any other race the user enabled alongside it — e.g.
 * a roster of {Human, Demon, Beastfolk} — would never actually appear as a substitute. Every
 * enabled race needs an equal shot at being picked, not just the first found or a hardcoded
 * favorite.
 */
export function resolveAllowedCharacterRaceId(raceId: number, races: readonly Race[] | null | undefined): number {
  if (!races?.length) return raceId;
  const requested = races.find(race => race.i === raceId);
  // Bound servitors (wyrmkin, half_elf, fallen_angel, skeleton, zombie) are generated through explicit host demographic rules.
  // They should never be randomized away by character race allow-lists.
  if (requested && !requested.removed && isBoundServitorRaceKey(requested.key)) {
    return requested.i;
  }
  // Lich ruler is preserved when explicitly requested for ruler positions.
  if (requested && !requested.removed && isLichRaceKey(requested.key)) {
    return requested.i;
  }
  const allowed = new Set(getAllowedCharacterRaceKeys());
  if (requested && !requested.removed && allowed.has(requested.key)) return requested.i;

  const candidates = filterAllowedCharacterRaces(races);
  if (!candidates.length) return raceId;
  return candidates[Math.floor(Math.random() * candidates.length)]!.i;
}

/**
 * Resolve Garments/Arms/… good ids for loadout seeding without importing the economy module.
 * Prefers live economy goods (pack mirror or simulation slice); falls back to default catalogue ids.
 */
export function resolveLoadoutGoodsCatalog(): LoadoutGoodsCatalog {
  const candidates: NamedGoodRef[][] = [];

  try {
    const pack = getWorldContext().pack as { goods?: NamedGoodRef[] };
    if (Array.isArray(pack.goods) && pack.goods.length > 0) candidates.push(pack.goods);
  } catch {
    // Context not ready in pure unit tests.
  }

  try {
    const economyGoods = _api?.simulationContext?.extensions?.economy?.goods;
    if (Array.isArray(economyGoods) && economyGoods.length > 0) {
      candidates.push(economyGoods as NamedGoodRef[]);
    }
  } catch {
    // Optional path.
  }

  for (const goods of candidates) {
    const catalog = buildLoadoutGoodsCatalog(goods);
    if (catalog) return catalog;
  }
  return { ...FALLBACK_LOADOUT_GOOD_IDS };
}

/** Culture.type fashion hint for loadout seed (Nomadic / Hunting → furs, etc.). */
export function resolveCultureTypeForLoadout(cultureId: number): string | undefined {
  try {
    const culture = getWorldContext().pack.cultures?.[cultureId] as { type?: string } | undefined;
    return typeof culture?.type === "string" ? culture.type : undefined;
  } catch {
    return undefined;
  }
}

/** Character id → known technology ids, or `"all"`. Missing slice field is an empty record. */
export type PersonalTechnologyKnowledge = Record<string, "all" | string[]>;

export function getPersonalTechnologyKnowledge(): PersonalTechnologyKnowledge {
  const slice = _api?.simulationContext?.extensions?.characters as Record<string, unknown> | undefined;
  const stored = slice?.personalTechnologyKnowledge;
  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    return stored as PersonalTechnologyKnowledge;
  }
  return {};
}

export function setPersonalTechnologyKnowledge(value: PersonalTechnologyKnowledge): void {
  const extensions = getApi().simulationContext?.extensions;
  if (!extensions) return;
  let slice = extensions.characters;
  if (!slice) {
    slice = {};
    extensions.characters = slice;
  }
  slice.personalTechnologyKnowledge = value;
}

/** Details can be detached; their numeric ids must never be reused for another person. */
export function nextCharacterId(characters: readonly Character[] = getCharacters()): number {
  let max = characters.reduce((max, c) => Math.max(max, c.i), 0);
  // Regeneration may supply a filtered working list while old details still exist.
  const existing = _api ? getCharacters() : [];
  max = existing.reduce((max, c) => Math.max(max, c.i), max);
  const simulation = _api?.simulationContext;
  if (simulation?.extensions) simulation.extensions.characters ??= {};
  const slice = simulation?.extensions?.characters;
  const reference = simulation?.extensions && readReference(simulation);
  if (reference) max = reference.people.reduce((max, person) => Math.max(max, person.id), max);
  if (!slice) return max + 1;
  const next = Math.max(max + 1, Number(slice.nextCharacterId) || 1);
  slice.nextCharacterId = next + 1;
  return next;
}
