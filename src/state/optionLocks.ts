import { simEvents } from "@/simulation/events";
import { simulationSettings } from "@/simulation/ports";
import { isAppPreferenceKey, OPTION_SETTINGS, WORLD_OPTION_SETTINGS } from "./settingsCatalog";

/**
 * The browser's stored option values (docs/plan/options-three-sections.md K1, K6). Kept apart from
 * domUtils so generators can read a lock without importing dialog/DOM helpers (S1).
 *
 * Two keys hold them (§6 6.): `fmg-locks`, the values the next map takes (a lockable setting's entry
 * is its lock: its presence pins the option across randomized regeneration), and `fmg-app`, this
 * browser's preferences and the state of its preference stores. A setting goes to `fmg-app` when the
 * settings catalog files it under `app`, otherwise to `fmg-locks`. The world settings' host values
 * (`fmg-*`) and the app flags (`version`, `debug`, …) keep keys of their own.
 *
 * A browser that stored the settings under their own names before K6 is adopted once, on first use:
 * every lock and preference moves over and the old keys are removed.
 */

export const LOCKS_STORAGE_KEY = "fmg-locks";
export const APP_STORAGE_KEY = "fmg-app";

/** The preference stores kept in `fmg-app`, by slot, with the key each persisted under before K6. */
const APP_STORE_LEGACY_KEYS = {
  uiPreferences: "fmg-ui-preferences",
  fastAdvance: "fmg-fast-advance",
  tradeAnimation: "trade-animation"
} as const;

export type AppStoreSlot = keyof typeof APP_STORE_LEGACY_KEYS;

type StoredValues = Record<string, string>;

interface AppStorage {
  preferences: StoredValues;
  stores: Partial<Record<AppStoreSlot, unknown>>;
}

/** Stored values kept under a name other than a catalog key, read by start-up and legacy upgrades. */
const LEGACY_STORED_KEYS = ["burg-groups", "regions", "initialPolityScope"] as const;

function storageSection(key: string): typeof LOCKS_STORAGE_KEY | typeof APP_STORAGE_KEY {
  return isAppPreferenceKey(key) ? APP_STORAGE_KEY : LOCKS_STORAGE_KEY;
}

/** Parsed entries by their text: reads (`locked()` among them) are frequent, writes rare. */
const parsedTexts = new Map<string, unknown>();

function parseObject(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  if (!parsedTexts.has(text)) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // A broken entry is read as empty and replaced by the next write.
    }
    if (parsedTexts.size >= 8) parsedTexts.clear();
    parsedTexts.set(text, parsed);
  }
  const value = parsedTexts.get(text);
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Only text values survive: every stored option value is text, as it was under its own key. */
function textValues(value: unknown): StoredValues {
  const values: StoredValues = {};
  if (!value || typeof value !== "object") return values;
  for (const [key, entry] of Object.entries(value)) if (typeof entry === "string") values[key] = entry;
  return values;
}

function readLocks(): StoredValues {
  adoptLegacyStoredSettings();
  return textValues(parseObject(simulationSettings.getItem(LOCKS_STORAGE_KEY)));
}

function readApp(): AppStorage {
  adoptLegacyStoredSettings();
  const object = parseObject(simulationSettings.getItem(APP_STORAGE_KEY));
  const stores = object?.stores && typeof object.stores === "object" ? (object.stores as AppStorage["stores"]) : {};
  return { preferences: textValues(object?.preferences), stores: { ...stores } };
}

function writeObject(key: string, value: unknown): void {
  simulationSettings.setItem(key, JSON.stringify(value));
}

/**
 * Moves settings stored under their own names (before K6) into `fmg-locks` and `fmg-app`, once per
 * settings source: it runs while a source has neither key, and writes both. Called before every read;
 * Node's `--settings` and a worker's memory settings are adopted the same way.
 */
export function adoptLegacyStoredSettings(): void {
  try {
    const hasLocks = simulationSettings.getItem(LOCKS_STORAGE_KEY) !== null;
    const hasApp = simulationSettings.getItem(APP_STORAGE_KEY) !== null;
    if (hasLocks && hasApp) return;
    const locks: StoredValues = {};
    const app: AppStorage = { preferences: {}, stores: {} };
    const names = [...Object.keys(OPTION_SETTINGS), ...Object.keys(WORLD_OPTION_SETTINGS), ...LEGACY_STORED_KEYS];
    const adopted: string[] = [];
    for (const name of names) {
      const value = simulationSettings.getItem(name);
      if (value === null) continue;
      const section = storageSection(name);
      if (section === APP_STORAGE_KEY ? hasApp : hasLocks) continue;
      if (section === APP_STORAGE_KEY) app.preferences[name] = value;
      else locks[name] = value;
      adopted.push(name);
    }
    if (!hasApp) {
      for (const [slot, legacyKey] of Object.entries(APP_STORE_LEGACY_KEYS) as [AppStoreSlot, string][]) {
        const text = simulationSettings.getItem(legacyKey);
        if (text === null) continue;
        try {
          app.stores[slot] = JSON.parse(text);
          adopted.push(legacyKey);
        } catch {
          // An unreadable store starts from its defaults.
        }
      }
      writeObject(APP_STORAGE_KEY, app);
    }
    if (!hasLocks) writeObject(LOCKS_STORAGE_KEY, locks);
    for (const name of adopted) simulationSettings.removeItem(name);
  } catch {
    // Blocked storage: nothing to adopt, and every read falls back to the defaults.
  }
}

/** The stored value of a setting, or `null` when none is stored. */
export function readStoredOption(key: string): string | null {
  const values = storageSection(key) === APP_STORAGE_KEY ? readApp().preferences : readLocks();
  return Object.hasOwn(values, key) ? values[key] : null;
}

/** Stores a setting's value; for a lockable setting this also locks it. */
export function writeStoredOption(key: string, value: string): void {
  if (storageSection(key) === APP_STORAGE_KEY) {
    const app = readApp();
    app.preferences[key] = value;
    writeObject(APP_STORAGE_KEY, app);
  } else {
    const locks = readLocks();
    locks[key] = value;
    writeObject(LOCKS_STORAGE_KEY, locks);
  }
}

/** Forgets a setting's stored value without announcing a lock change. */
export function removeStoredOption(key: string): void {
  if (storageSection(key) === APP_STORAGE_KEY) {
    const app = readApp();
    if (!Object.hasOwn(app.preferences, key)) return;
    delete app.preferences[key];
    writeObject(APP_STORAGE_KEY, app);
  } else {
    const locks = readLocks();
    if (!Object.hasOwn(locks, key)) return;
    delete locks[key];
    writeObject(LOCKS_STORAGE_KEY, locks);
  }
}

/**
 * A preference store's slot in `fmg-app`, with the `localStorage` contract zustand's `persist` and the
 * stores' own readers expect: the slot's state as JSON text, `null` when none is kept.
 */
export function appStoreStorage(slot: AppStoreSlot): {
  getItem(name: string): string | null;
  setItem(name: string, value: string): void;
  removeItem(name: string): void;
} {
  return {
    getItem: () => {
      const value = readApp().stores[slot];
      return value === undefined ? null : JSON.stringify(value);
    },
    setItem: (_name, value) => {
      const app = readApp();
      app.stores[slot] = JSON.parse(value);
      writeObject(APP_STORAGE_KEY, app);
    },
    removeItem: () => {
      const app = readApp();
      delete app.stores[slot];
      writeObject(APP_STORAGE_KEY, app);
    }
  };
}

export function unlock(id: string): void {
  removeStoredOption(id);
  simEvents.dispatchEvent(new CustomEvent("fmg:lock-changed", { detail: { id, locked: false } }));
}

export function locked(id: string): boolean {
  return readStoredOption(id) !== null;
}
