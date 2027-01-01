import { describe, expect, it } from "vitest";
import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import type { SettlementIdMap } from "@/simulation/settlementRebuild";
import type { ScheduledChronicleEvent, ScheduledChronicleWar } from "@/types/chronicleImport";
import type { ChronicleEvent } from "@/types/models";
import {
  advanceScheduledChronicle,
  mergeScheduledChronicleStates,
  repointScheduledChronicle
} from "./scheduledChronicle";

const event = (
  id: string,
  date: [number, number, number],
  extra: Partial<ScheduledChronicleEvent> = {}
): ScheduledChronicleEvent => ({
  id,
  year: date[0],
  month: date[1],
  day: date[2],
  from: 1,
  to: 2,
  action: "launched a battle against its enemy",
  rawText: id,
  ...extra
});

const createWar = (events: ScheduledChronicleEvent[]): ScheduledChronicleWar => ({
  key: "hyw",
  name: "Hundred Years' War",
  startYear: 1337,
  endYear: 1360,
  attacker: 1,
  defender: 2,
  events
});

function createWorld(events: ScheduledChronicleEvent[]) {
  const world = {
    pack: {
      states: [
        { i: 0, diplomacy: [["Old war", { id: "old", yearsAgo: 30, from: 1, to: 3 }]] },
        { i: 1, diplomacy: ["x", "x", "Neutral", "Neutral"] },
        { i: 2, diplomacy: ["x", "Neutral", "x", "Neutral"] },
        { i: 3, diplomacy: ["x", "Neutral", "Neutral", "x"] }
      ],
      burgs: [0, { i: 1 }, { i: 2, removed: true }]
    }
  } as unknown as WorldContext;
  const simulation = { scheduledChronicle: [createWar(events)] } as unknown as SimulationContext;
  const advanceTo = (year: number, month: number, day: number) => {
    Object.assign(simulation, { currentYear: year, currentMonth: month, currentDay: day });
    return advanceScheduledChronicle(world, simulation);
  };
  const history = () => world.pack.states[0].diplomacy as unknown as [string, ...ChronicleEvent[]][];
  return { world, simulation, advanceTo, history };
}

describe("scheduled chronicle", () => {
  it("brings an event about once, on its day, with its relation and war record", () => {
    const { world, simulation, advanceTo, history } = createWorld([
      event("forfeit", [1337, 5, 24], { relationAfter: "Enemy", toBurg: 1 }),
      event("peace", [1360, 5, 8], { relationAfter: "Neutral", toBurg: 2 })
    ]);
    const { states } = world.pack;
    expect(advanceTo(1337, 5, 23)).toBe(false);
    expect(history()).toHaveLength(1);

    expect(advanceTo(1337, 5, 24)).toBe(true);
    expect(advanceTo(1337, 5, 25)).toBe(false);
    expect(history().map(group => group[0])).toEqual(["Hundred Years' War", "Old war"]);
    expect(history()[0].slice(1)).toMatchObject([{ id: "forfeit", yearsAgo: 0, toBurg: 1, warId: "chronicle-hyw" }]);
    expect([states[1].diplomacy![2], states[2].diplomacy![1]]).toEqual(["Enemy", "Enemy"]);
    expect(states[1].campaigns).toMatchObject([{ start: 1337, attacker: 1, defender: 2, chronicleKey: "hyw" }]);
    expect(states[1].campaigns![0].end).toBeUndefined();

    advanceTo(1360, 5, 8);
    expect(
      history()[0]
        .slice(1)
        .map(entry => (entry as ChronicleEvent).id)
    ).toEqual(["forfeit", "peace"]);
    expect((history()[0][2] as ChronicleEvent).toBurg).toBeUndefined(); // the town is gone
    expect(states[2].diplomacy![1]).toBe("Neutral");
    expect(states[2].campaigns).toHaveLength(1);
    expect(states[2].campaigns![0].end).toBe(1360);
    expect(simulation.scheduledChronicle).toBeUndefined();
  });

  it("misses nothing when a step jumps over several dates", () => {
    const { advanceTo, history } = createWorld([event("a", [1346, 8, 26]), event("b", [1347, 8, 3])]);
    advanceTo(1349, 1, 1);
    expect(history()[0].slice(1)).toMatchObject([
      { id: "a", yearsAgo: 3 },
      { id: "b", yearsAgo: 2 }
    ]);
  });

  it("drops the events of a State that is gone and ends the war they left", () => {
    const { world, simulation, advanceTo, history } = createWorld([event("a", [1340, 1, 1]), event("b", [1341, 1, 1])]);
    advanceTo(1340, 1, 1);
    world.pack.states[2].removed = true;
    advanceTo(1341, 1, 1);
    expect(history()[0]).toHaveLength(2);
    expect(world.pack.states[1].campaigns![0].end).toBe(1360);
    expect(simulation.scheduledChronicle).toBeUndefined();
  });

  it("follows merged States and rebuilt towns and States", () => {
    const { simulation } = createWorld([event("a", [1340, 1, 1], { toBurg: 1 }), event("b", [1341, 1, 1], { to: 3 })]);
    mergeScheduledChronicleStates(simulation, 3, [1]);
    expect(simulation.scheduledChronicle![0]).toMatchObject({ attacker: 3, defender: 2 });
    expect(simulation.scheduledChronicle![0].events).toMatchObject([
      { from: 3, to: 2 },
      { from: 3, to: 3 }
    ]);
    const links = (territory: Record<number, number>) => ({ territory, successor: {} });
    repointScheduledChronicle(simulation, {
      states: links({ 2: 5, 3: 4 }),
      burgs: links({ 1: 9 }),
      provinces: links({}),
      oldBurgs: {}
    } as SettlementIdMap);
    expect(simulation.scheduledChronicle![0].events[0]).toMatchObject({ from: 4, to: 5, toBurg: 9 });
  });
});
