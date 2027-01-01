/**
 * Reads the chronicle of a GeoJSON file (`fmgScenario.chronicle`, docs/plan/geojson-importer.md §4.4).
 * The file is the user's, so every field is checked before it can reach the map.
 */
import {
  CHRONICLE_EVENT_KINDS,
  CHRONICLE_RELATIONS,
  type ChronicleEventKind,
  type ChroniclePlace,
  type ChronicleRelation,
  type ChronicleScenario,
  type ChronicleScenarioEvent,
  type ChronicleScenarioWar,
  type ChronicleText
} from "@/types/chronicleImport";
import { getDaysInMonth } from "@/utils/seasonUtils";

export type ChronicleParseError = "invalidJson" | "noChronicle" | "invalidChronicle";

export type ChronicleParseResult =
  | { readonly ok: true; readonly scenario: ChronicleScenario }
  /** `path` names the field at fault. */
  | { readonly ok: false; readonly error: ChronicleParseError; readonly path: string };

class FieldError extends Error {}

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readRecord(value: unknown, path: string): JsonRecord {
  if (!isRecord(value)) throw new FieldError(path);
  return value;
}

/** Keys end up in element ids and lookups, so they stay plain. */
function readKey(value: unknown, path: string): string {
  if (typeof value !== "string" || !/^[\w-]+$/.test(value)) throw new FieldError(path);
  return value;
}

function readInteger(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new FieldError(path);
  return value;
}

function readText(value: unknown, path: string): ChronicleText {
  if (typeof value === "string" && value.trim()) return value;
  const record = readRecord(value, path);
  const texts = Object.values(record);
  if (!texts.length || texts.some(text => typeof text !== "string" || !text.trim())) throw new FieldError(path);
  return record as Record<string, string>;
}

function readPlaces(value: unknown, path: string): Record<string, ChroniclePlace> {
  if (value === undefined) return {};
  return Object.fromEntries(
    Object.entries(readRecord(value, path)).map(([key, raw]) => {
      const at = `${path}.${key}`;
      const place = readRecord(raw, at);
      const name = readText(place.name, `${at}.name`);
      if (place.lon === undefined && place.lat === undefined) return [readKey(key, at), { name }];
      const { lon, lat } = place;
      if (typeof lon !== "number" || !(Math.abs(lon) <= 180)) throw new FieldError(`${at}.lon`);
      if (typeof lat !== "number" || !(Math.abs(lat) <= 90)) throw new FieldError(`${at}.lat`);
      return [readKey(key, at), { name, lon, lat }];
    })
  );
}

function readEvent(value: unknown, path: string): ChronicleScenarioEvent {
  const raw = readRecord(value, path);
  const year = readInteger(raw.year, `${path}.year`, 0, 9999);
  const month = raw.month === undefined ? undefined : readInteger(raw.month, `${path}.month`, 1, 12);
  if (raw.day !== undefined && month === undefined) throw new FieldError(`${path}.month`);
  const day =
    raw.day === undefined ? undefined : readInteger(raw.day, `${path}.day`, 1, getDaysInMonth(year, month as number));
  if (!CHRONICLE_EVENT_KINDS.includes(raw.kind as ChronicleEventKind)) throw new FieldError(`${path}.kind`);
  if (raw.relationAfter !== undefined && !CHRONICLE_RELATIONS.includes(raw.relationAfter as ChronicleRelation))
    throw new FieldError(`${path}.relationAfter`);
  return {
    key: readKey(raw.key, `${path}.key`),
    year,
    month,
    day,
    kind: raw.kind as ChronicleEventKind,
    fromKey: readKey(raw.fromKey, `${path}.fromKey`),
    toKey: readKey(raw.toKey, `${path}.toKey`),
    toBurgKey: raw.toBurgKey === undefined ? undefined : readKey(raw.toBurgKey, `${path}.toBurgKey`),
    relationAfter: raw.relationAfter as ChronicleRelation | undefined,
    text: readText(raw.text, `${path}.text`)
  };
}

function assertUniqueKeys(entries: readonly { readonly key: string }[], path: string): void {
  const seen = new Set<string>();
  entries.forEach((entry, index) => {
    if (seen.has(entry.key)) throw new FieldError(`${path}[${index}].key`);
    seen.add(entry.key);
  });
}

function readWar(value: unknown, path: string): ChronicleScenarioWar {
  const raw = readRecord(value, path);
  if (!Array.isArray(raw.events)) throw new FieldError(`${path}.events`);
  const events = raw.events.map((event, index) => readEvent(event, `${path}.events[${index}]`));
  assertUniqueKeys(events, `${path}.events`);
  const startYear = readInteger(raw.startYear, `${path}.startYear`, 0, 9999);
  return {
    key: readKey(raw.key, `${path}.key`),
    name: readText(raw.name, `${path}.name`),
    startYear,
    endYear: raw.endYear === undefined ? undefined : readInteger(raw.endYear, `${path}.endYear`, startYear, 9999),
    attackerKey: readKey(raw.attackerKey, `${path}.attackerKey`),
    defenderKey: readKey(raw.defenderKey, `${path}.defenderKey`),
    events
  };
}

export function parseChronicleScenario(source: string): ChronicleParseResult {
  let root: unknown;
  try {
    root = JSON.parse(source);
  } catch {
    return { ok: false, error: "invalidJson", path: "" };
  }
  const scenario = isRecord(root) ? root.fmgScenario : undefined;
  if (!isRecord(scenario) || !Array.isArray(scenario.chronicle) || !scenario.chronicle.length)
    return { ok: false, error: "noChronicle", path: "fmgScenario.chronicle" };
  try {
    const wars = scenario.chronicle.map((war, index) => readWar(war, `chronicle[${index}]`));
    assertUniqueKeys(wars, "chronicle");
    return {
      ok: true,
      scenario: { states: readPlaces(scenario.states, "states"), burgs: readPlaces(scenario.burgs, "burgs"), wars }
    };
  } catch (error) {
    if (error instanceof FieldError) return { ok: false, error: "invalidChronicle", path: error.message };
    throw error;
  }
}
