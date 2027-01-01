/**
 * Events of an imported chronicle that are still to come (docs/plan/geojson-importer.md §4.5). They wait in
 * `simulation.scheduledChronicle` and, when their day arrives, enter the Relations history, change the
 * relation of their two states and keep the war record. Battles move no troops, people or land.
 */
import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import type { SettlementIdMap } from "@/simulation/settlementRebuild";
import { chronicleWarId, type ScheduledChronicleEvent, type ScheduledChronicleWar } from "@/types/chronicleImport";
import type { ChronicleEvent, State } from "@/types/models";

type ChronicleGroup = (string | ChronicleEvent)[];

const dateNumber = (date: { year: number; month: number; day: number }) =>
  date.year * 10000 + date.month * 100 + date.day;

function addToHistory(states: State[], war: ScheduledChronicleWar, event: ChronicleEvent): void {
  const warId = chronicleWarId(war.key);
  const groups = (states[0].diplomacy ?? []) as unknown as ChronicleGroup[];
  const group = groups.find(candidate => candidate.some(entry => typeof entry === "object" && entry?.warId === warId));
  if (group?.some(entry => typeof entry === "object" && entry?.id === event.id)) return;
  // The newest war stands first; within it the events run from the oldest.
  const others = groups.filter(candidate => candidate !== group && candidate.length);
  states[0].diplomacy = [[...(group ?? [war.name]), event], ...others] as unknown as State["diplomacy"];
}

function setRelation(states: State[], a: number, b: number, relation: string): void {
  const relationsOfA = states[a].diplomacy;
  const relationsOfB = states[b].diplomacy;
  if (relationsOfA) relationsOfA[b] = relation;
  if (relationsOfB) relationsOfB[a] = relation;
}

/** Opens the war record with the war's first event and closes it after its last. */
function keepWarRecord(states: State[], war: ScheduledChronicleWar, year: number): void {
  const { attacker, defender } = war;
  if (!attacker || !defender || attacker === defender) return;
  const end = war.events.length ? {} : { end: war.endYear ?? year };
  for (const id of [attacker, defender]) {
    const state = states[id];
    if (!state?.i || state.removed) continue;
    const campaigns = state.campaigns ?? [];
    state.campaigns = campaigns.some(campaign => campaign.chronicleKey === war.key)
      ? campaigns.map(campaign => (campaign.chronicleKey === war.key ? { ...campaign, ...end } : campaign))
      : [...campaigns, { name: war.name, start: war.startYear, ...end, attacker, defender, chronicleKey: war.key }];
  }
}

/**
 * Brings about every event dated up to today; a step may cover a month, so the day is not compared for
 * equality. An event of a State that no longer exists is dropped. Returns whether anything was due.
 */
export function advanceScheduledChronicle(world: WorldContext, simulation: SimulationContext): boolean {
  const wars = simulation.scheduledChronicle;
  if (!wars?.length) return false;
  const now = dateNumber({
    year: simulation.currentYear,
    month: simulation.currentMonth,
    day: simulation.currentDay
  });
  const isDue = (event: ScheduledChronicleEvent) => dateNumber(event) <= now;
  if (!wars.some(war => war.events.some(isDue))) return false;

  const { states, burgs } = world.pack;
  const isLive = (id: number) => Boolean(states[id]?.i && !states[id].removed);
  const due = wars
    .flatMap(war => war.events.filter(isDue).map(event => ({ war, event })))
    .sort((a, b) => dateNumber(a.event) - dateNumber(b.event));
  const waiting = wars.map(war => ({ ...war, events: war.events.filter(event => !isDue(event)) }));
  const happened = new Set<string>();

  for (const { war, event } of due) {
    const { from, to, toBurg } = event;
    if (!isLive(from) || !isLive(to) || from === to) continue;
    const hasTown = toBurg !== undefined && burgs[toBurg]?.i && !burgs[toBurg].removed;
    addToHistory(states, war, {
      id: event.id,
      yearsAgo: simulation.currentYear - event.year,
      from,
      to,
      ...(hasTown ? { toBurg } : {}),
      action: event.action,
      rawText: event.rawText,
      warId: chronicleWarId(war.key)
    });
    if (event.relationAfter) setRelation(states, from, to, event.relationAfter);
    happened.add(war.key);
  }
  for (const war of waiting) {
    // A war whose last events were dropped still ends, if it had begun.
    const begun = [war.attacker, war.defender].some(
      id => id && states[id]?.campaigns?.some(campaign => campaign.chronicleKey === war.key)
    );
    if (happened.has(war.key) || (begun && !war.events.length)) keepWarRecord(states, war, simulation.currentYear);
  }

  const left = waiting.filter(war => war.events.length);
  if (left.length) simulation.scheduledChronicle = left;
  else delete simulation.scheduledChronicle;
  return true;
}

/** Renumbers the states and towns of the waiting events; 0 is none, and an event without a state is dropped later. */
function renumber(
  simulation: SimulationContext,
  stateId: (id: number) => number,
  burgId: (id: number) => number = id => id
): void {
  if (!simulation.scheduledChronicle) return;
  simulation.scheduledChronicle = simulation.scheduledChronicle.map(war => ({
    ...war,
    ...(war.attacker && war.defender ? { attacker: stateId(war.attacker), defender: stateId(war.defender) } : {}),
    events: war.events.map(({ toBurg, ...event }) => {
      const burg = toBurg && burgId(toBurg);
      return { ...event, from: stateId(event.from), to: stateId(event.to), ...(burg ? { toBurg: burg } : {}) };
    })
  }));
}

/** The ruling State takes over what was to come for the absorbed ones. */
export function mergeScheduledChronicleStates(
  simulation: SimulationContext,
  rulingStateId: number,
  absorbedStateIds: readonly number[]
): void {
  renumber(simulation, id => (absorbedStateIds.includes(id) ? rulingStateId : id));
}

/** Follows a rebuild of the towns or States by Tools: whoever holds the old capital's place carries on. */
export function repointScheduledChronicle(simulation: SimulationContext, ids: SettlementIdMap): void {
  renumber(
    simulation,
    id => ids.states.territory[id] ?? 0,
    id => ids.burgs.territory[id] ?? 0
  );
}
