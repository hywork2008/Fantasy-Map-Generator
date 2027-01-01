/**
 * Turns an imported chronicle into Relations history groups for one map (docs/plan/geojson-importer.md §4.4).
 * Pure: the world is read from the arguments and nothing is written.
 */
import {
  type ChronicleDate,
  type ChronicleEventKind,
  type ChronicleImportReport,
  type ChroniclePlace,
  type ChronicleScenario,
  type ChronicleScenarioEvent,
  type ChronicleText,
  chronicleWarId,
  type ImportedChronicleWar,
  type ScheduledChronicleEvent,
  type ScheduledChronicleWar
} from "@/types/chronicleImport";
import type { Burg, ChronicleEvent, State } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import type { EarthRegionGeoref } from "@/types/WorldState";
import { getPackQuadtree } from "@/utils/graphUtils";
import { georefLonLatToMap } from "@/utils/localTerrainGeoref";

/** Key to the id on the map; a missing key has no match. */
export type ChronicleIds = Readonly<Record<string, number>>;

/** Farthest town that may stand for a named one, in degrees of latitude (about 110 km). */
const NEAREST_TOWN_LIMIT_DEG = 1;

/**
 * The stored action of each kind. The renderer draws an arrow for those starting with "declared a war" and
 * "launched a"; `diplomacyHeat.ts` gives the peaceful ones no weight.
 */
export const CHRONICLE_ACTIONS: Readonly<Record<ChronicleEventKind, string>> = {
  war_start: "declared a war on its rival",
  battle: "launched a battle against its enemy",
  siege: "launched a siege against its enemy",
  campaign: "launched a campaign against its enemy",
  truce: "agreed to a truce",
  treaty: "signed a treaty",
  political: "political event"
};

export function chronicleText(text: ChronicleText, language: string): string {
  if (typeof text === "string") return text;
  return text[language] ?? text.en ?? Object.values(text)[0];
}

const normalizeName = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();

function placeNames(place: ChroniclePlace): Set<string> {
  const names = typeof place.name === "string" ? [place.name] : Object.values(place.name);
  return new Set(names.map(normalizeName));
}

const liveStates = (pack: PackedGraph): State[] => pack.states.filter(state => state.i && !state.removed);
const liveBurgs = (pack: PackedGraph): Burg[] => pack.burgs.filter(burg => burg?.i && !burg.removed);

/** Map position of a place, or null when the map has no real terrain under it or the place is off the map. */
function placePoint(
  place: ChroniclePlace,
  georef: EarthRegionGeoref | undefined,
  width: number,
  height: number
): { x: number; y: number } | null {
  if (!georef || place.lon === undefined || place.lat === undefined) return null;
  const point = georefLonLatToMap(georef, place.lon, place.lat, width, height);
  return point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height ? point : null;
}

export interface ChronicleMap {
  readonly pack: PackedGraph;
  /** `options.earthRegion`: the terrain's own place on the globe, which a moved climate window does not change. */
  readonly georef?: EarthRegionGeoref;
  readonly width: number;
  readonly height: number;
}

/**
 * States for the scenario's keys: the one of that name, else the one holding the land at its capital's place.
 * No state stands for two keys: events between the two would be lost, so the user chooses the others.
 */
export function suggestChronicleStates(scenario: ChronicleScenario, map: ChronicleMap): Record<string, number> {
  const { pack, georef, width, height } = map;
  const states = liveStates(pack);
  const places = Object.entries(scenario.states);
  const ids: Record<string, number> = {};
  const taken = new Set<number>();
  const take = (key: string, id: number) => {
    if (!id || taken.has(id) || pack.states[id]?.removed) return;
    ids[key] = id;
    taken.add(id);
  };
  for (const [key, place] of places) {
    const names = placeNames(place);
    take(key, states.find(state => names.has(normalizeName(state.name)))?.i ?? 0);
  }
  for (const [key, place] of places) {
    if (ids[key]) continue;
    const point = placePoint(place, georef, width, height);
    const cell = point && getPackQuadtree(pack.cells.p).find(point.x, point.y)?.[2];
    if (typeof cell === "number") take(key, pack.cells.state[cell]);
  }
  return ids;
}

/** Towns for the scenario's keys: the one of that name, else the nearest within about 110 km of its place. */
export function matchChronicleBurgs(scenario: ChronicleScenario, map: ChronicleMap): Record<string, number> {
  const { pack, georef, width, height } = map;
  const burgs = liveBurgs(pack);
  const ids: Record<string, number> = {};
  const limit = georef ? (NEAREST_TOWN_LIMIT_DEG / (georef.north - georef.south)) * height : 0;
  for (const [key, place] of Object.entries(scenario.burgs)) {
    const names = placeNames(place);
    const named = burgs.find(burg => burg.name && names.has(normalizeName(burg.name)));
    if (named) {
      ids[key] = named.i as number;
      continue;
    }
    const point = placePoint(place, georef, width, height);
    if (!point) continue;
    let best = limit;
    for (const burg of burgs) {
      const distance = Math.hypot(burg.x - point.x, burg.y - point.y);
      if (distance > best) continue;
      best = distance;
      ids[key] = burg.i as number;
    }
  }
  return ids;
}

/** An event dated to a month or a year counts from its first day. */
const dateNumber = (date: { year: number; month?: number; day?: number }) =>
  date.year * 10000 + (date.month ?? 1) * 100 + (date.day ?? 1);

/** The Relations history shows the year only, so the month and day lead the text. */
function datedText(event: ChronicleScenarioEvent, language: string): string {
  const text = chronicleText(event.text, language);
  if (event.month === undefined) return text;
  const format = new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, {
    month: "long",
    ...(event.day === undefined ? {} : { day: "numeric" }),
    timeZone: "UTC"
  });
  return `${format.format(new Date(Date.UTC(2000, event.month - 1, event.day ?? 1)))}: ${text}`;
}

export interface ChronicleImportInput {
  readonly scenario: ChronicleScenario;
  readonly states: ChronicleIds;
  readonly burgs: ChronicleIds;
  readonly today: ChronicleDate;
  readonly language: string;
}

/** The wars that have begun by today with their events up to today, and what of each war is still to come. */
export function buildChronicleImport(input: ChronicleImportInput): {
  wars: ImportedChronicleWar[];
  scheduled: ScheduledChronicleWar[];
  report: ChronicleImportReport;
} {
  const { scenario, states, burgs, today, language } = input;
  const now = dateNumber(today);
  const report = { imported: 0, scheduled: 0, withoutStates: 0, withoutTown: 0 };
  const wars: ImportedChronicleWar[] = [];
  const scheduled: ScheduledChronicleWar[] = [];

  for (const war of scenario.wars) {
    const warId = chronicleWarId(war.key);
    const past: ChronicleEvent[] = [];
    const future: ScheduledChronicleEvent[] = [];
    for (const event of [...war.events].sort((a, b) => dateNumber(a) - dateNumber(b))) {
      const from = states[event.fromKey];
      const to = states[event.toKey];
      if (!from || !to || from === to) {
        report.withoutStates++;
        continue;
      }
      const toBurg = event.toBurgKey === undefined ? undefined : burgs[event.toBurgKey];
      if (!toBurg) report.withoutTown++;
      const common = {
        id: `${warId}-${event.key}`,
        from,
        to,
        ...(toBurg ? { toBurg } : {}),
        action: CHRONICLE_ACTIONS[event.kind],
        rawText: datedText(event, language)
      };
      if (dateNumber(event) <= now) {
        report.imported++;
        past.push({ ...common, yearsAgo: today.year - event.year, warId });
      } else {
        report.scheduled++;
        const { year, month = 1, day = 1, relationAfter } = event;
        future.push({ ...common, year, month, day, ...(relationAfter ? { relationAfter } : {}) });
      }
    }
    const { key, startYear, endYear } = war;
    const name = chronicleText(war.name, language);
    const attacker = states[war.attackerKey];
    const defender = states[war.defenderKey];
    const leaders = attacker && defender && attacker !== defender ? { attacker, defender } : undefined;
    if (past.length) {
      const ended = !future.length && endYear !== undefined && endYear <= today.year;
      const campaign = leaders && {
        name,
        start: startYear,
        ...(ended ? { end: endYear } : {}),
        ...leaders,
        chronicleKey: key
      };
      wars.push({ key, name, events: past, ...(campaign ? { campaign } : {}) });
    }
    if (future.length)
      scheduled.push({
        key,
        name,
        startYear,
        ...(endYear === undefined ? {} : { endYear }),
        ...leaders,
        events: future
      });
  }
  return { wars, scheduled, report };
}
