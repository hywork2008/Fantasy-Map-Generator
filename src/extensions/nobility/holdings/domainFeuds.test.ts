import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  initEconomyContext,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { setMoneyLedger } from "@/extensions/economy/generators/accounts";
import type { Market } from "@/extensions/economy/generators/marketTypes";
import { isPlayerConflictAuthorized } from "@/extensions/nobility/conflictDirector";
import {
  clearNobilityContext,
  getConflictAuthorizations,
  getDomainFeuds,
  getOutlawedUntilYear,
  initNobilityContext,
  setHoldingsLedger,
  setRulerId
} from "@/extensions/nobility/nobilityContext";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import {
  executeLordForeignWarAction,
  findAdjacentWarTargets,
  runAiLordWarAnnual,
  selectCedeableBorderCells,
  startDomainFeud,
  tickDomainFeuds
} from "./domainFeuds";
import type { NobleHolding } from "./types";

describe("domainFeuds & lord war actions (Phase 5)", () => {
  let api: SimulationExtensionAPI;
  let market: Market;
  let ledgerSum: number;

  beforeEach(() => {
    ledgerSum = 0;
    market = {
      i: 1,
      name: "Market",
      centerBurg: 1,
      stateId: 1,
      goods: {},
      marketTreasury: { balance: 200 },
      foodLedger: { ruralHouseholdWealth: 500, exportable: 20, storageOverflow: 0 }
    } as unknown as Market;

    api = {
      worldContext: {
        options: { year: 1250, historicalPeriod: "highMedieval", conflictAutonomy: "playerDirected" },
        pack: {
          cultures: [
            { i: 0, base: 0 },
            { i: 1, name: "German", base: 0 },
            { i: 2, name: "English", base: 1 }
          ],
          states: [
            { i: 0 },
            {
              i: 1,
              name: "Empire",
              form: "Monarchy",
              formName: "Empire",
              culture: 1,
              capital: 1,
              treasury: 300,
              diplomacy: ["x", "x", "Rival"]
            },
            {
              i: 2,
              name: "Neighbor",
              form: "Monarchy",
              formName: "Kingdom",
              culture: 2,
              capital: 2,
              treasury: 300,
              diplomacy: ["x", "Rival", "x"]
            }
          ],
          burgs: [
            { i: 0 },
            { i: 1, state: 1, cell: 1, market: 1, name: "ImperialCap", population: 10 },
            { i: 2, state: 2, cell: 6, market: 1, name: "ForeignCap", population: 10 },
            { i: 3, state: 1, cell: 3, market: 1, name: "LoserSeat", population: 5 }
          ],
          cells: {
            i: [0, 1, 2, 3, 4, 5, 6],
            h: [10, 35, 35, 35, 35, 35, 35],
            pop: [0, 5, 5, 5, 5, 5, 5],
            state: [0, 1, 1, 1, 1, 1, 2],
            // 1(cap) - 2(h1) - 4(h2) - 3(h2 seat) - 5(h2) ; 2 also borders 6(state 2)
            c: [[], [2], [1, 4, 6], [4, 5], [2, 3], [3], [2]]
          },
          characters: [
            {
              i: 1,
              state: 1,
              wealth: 500,
              skills: { martial: 60 },
              personality: { compassion: 50, greed: 40, honor: 75, boldness: 50 }
            },
            {
              i: 10,
              state: 1,
              wealth: 500,
              skills: { martial: 85 },
              personality: { compassion: 30, greed: 75, honor: 45, boldness: 80 }
            },
            {
              i: 11,
              state: 1,
              wealth: 500,
              skills: { martial: 30 },
              personality: { compassion: 60, greed: 40, honor: 60, boldness: 40 }
            },
            {
              i: 20,
              state: 2,
              wealth: 500,
              skills: { martial: 50 },
              personality: { compassion: 60, greed: 40, honor: 60, boldness: 30 }
            },
            {
              i: 21,
              state: 2,
              wealth: 500,
              skills: { martial: 50 },
              personality: { compassion: 50, greed: 50, honor: 50, boldness: 50 }
            }
          ]
        }
      },
      simulationContext: {
        currentYear: 1250,
        currentMonth: 4,
        currentDay: 1,
        extensions: { nobility: {}, economy: {} }
      },
      isExtensionEnabled: () => true,
      events: new EventTarget()
    } as unknown as SimulationExtensionAPI;

    initNobilityContext(api);
    initEconomyContext(api);
    setMarkets([market]);
    setMarketCellColumn(new Int32Array([0, 1, 1, 1, 1, 1, 1]));

    setRulerId(api.worldContext.pack.states[1]!, 1);
    setRulerId(api.worldContext.pack.states[2]!, 20);

    const holdings: NobleHolding[] = [
      {
        id: 1,
        stateId: 1,
        dignity: "duke",
        office: "none",
        tenure: "fief",
        cellIds: [2],
        provinceIds: [1],
        burgIds: [],
        knightFees: 20,
        holderKind: "character",
        holderCharacterId: 10,
        hereditary: true,
        frontier: true,
        seatName: "WestDuchy"
      },
      {
        id: 2,
        stateId: 1,
        dignity: "count",
        office: "none",
        tenure: "fief",
        cellIds: [3, 4, 5],
        provinceIds: [1],
        burgIds: [3],
        knightFees: 4,
        holderKind: "character",
        holderCharacterId: 11,
        hereditary: true,
        frontier: false,
        seatName: "LoserCounty",
        seatBurgId: 3
      },
      {
        id: 3,
        stateId: 2,
        dignity: "earl",
        office: "none",
        tenure: "fief",
        cellIds: [6],
        provinceIds: [2],
        burgIds: [2],
        knightFees: 8,
        holderKind: "character",
        holderCharacterId: 21,
        hereditary: true,
        frontier: true,
        seatName: "ForeignMarch",
        seatBurgId: 2
      }
    ];
    setHoldingsLedger(holdings);

    setMoneyLedger({
      post(_kind, _channel, delta) {
        ledgerSum += delta;
      }
    });
  });

  afterEach(() => {
    setMoneyLedger(null);
    clearEconomyContext();
    clearNobilityContext();
  });

  it("enforces formal foreign war notice days before authorization activates and localized moderate border raids", () => {
    const targets = findAdjacentWarTargets(1);
    expect(targets.foreign.map(f => f.stateId)).toEqual([2]);
    expect(targets.domestic.map(d => d.holdingId)).toEqual([2]);

    // Border raid against moderate neighbor ruler (boldness=30) stays localized (no Enemy flip), transfers plunder cleanly.
    const raid = executeLordForeignWarAction(1, 2, "border_raid", { targetHoldingId: 3 });
    expect(raid.ok).toBe(true);
    expect(raid.escalatedToFullWar).toBe(false);
    expect(raid.plundered).toBeGreaterThan(0);
    expect(api.worldContext.pack.states[1]!.diplomacy[2]).toBe("Rival");
    expect(Math.abs(ledgerSum)).toBeLessThan(0.05);

    // Formal war sets 3-day notice (German duke = autonomous, legal).
    const formal = executeLordForeignWarAction(1, 2, "formal", { targetHoldingId: 3 });
    expect(formal.ok).toBe(true);
    expect(formal.noticeDays).toBe(3);
    expect(formal.escalatedToFullWar).toBe(true);
    // The defender's record says it answers a lord's war, not a player's.
    expect(getConflictAuthorizations(api.worldContext.pack.states[2]!)[1]?.origin).toBe("lord_defense");
    // Inactive while noticeRemainingDays > 0.
    expect(isPlayerConflictAuthorized(1, 2)).toBe(false);
    tickDomainFeuds(3);
    expect(isPlayerConflictAuthorized(1, 2)).toBe(true);
  });

  it("resolves domestic feuds without touching state.diplomacy, conserves reparations, and guards border cell cession", () => {
    const started = startDomainFeud(1, 2, "formal_feud");
    expect(started.ok).toBe(true);
    expect(api.worldContext.pack.states[1]!.diplomacy[2]).toBe("Rival");

    // In cell graph: h2 has [3(seat), 4(border with h1), 5(attached to 3)].
    // Cell 4 is adjacent to h1(cell 2), not seat(3), not capital(1), and removing 4 leaves [3, 5] connected!
    const holdings = api.simulationContext.extensions.nobility.holdings as NobleHolding[];
    const cedeable = selectCedeableBorderCells(holdings[0]!, holdings[1]!);
    expect(cedeable).toEqual([4]);

    // Run feud to resolution under playerDirected (AI-vs-AI: no cell cession!).
    // Day-scaled scoring: ten month-sized ticks.
    for (let i = 0; i < 10; i++) {
      tickDomainFeuds(30, { playerCharacterId: null });
    }
    const feud = getDomainFeuds()[0]!;
    expect(feud.resolvedYear).toBe(1250);
    expect(feud.plunderTotal).toBeGreaterThan(0);
    expect(holdings[1]!.cellIds).toContain(4); // No cell cession for AI-vs-AI in playerDirected!
    expect(Math.abs(ledgerSum)).toBeLessThan(0.05);
  });

  it("scales feud war score by elapsed days so daily and multi-day ticks agree", () => {
    expect(startDomainFeud(1, 2, "formal_feud").ok).toBe(true);
    const feud = getDomainFeuds()[0]!;
    const notice = feud.noticeRemainingDays;
    // Notice days plus 5 fighting days, one day at a time.
    for (let d = 0; d < notice + 5; d++) tickDomainFeuds(1, { playerCharacterId: null });
    const daily = feud.warScore;
    expect(daily).not.toBe(0);
    // Another 5 fighting days in one tick adds the same amount.
    tickDomainFeuds(5, { playerCharacterId: null });
    expect(feud.warScore).toBeCloseTo(daily * 2, 3);
  });

  it("triggers liege outlawry on severe violation and enforces 3-way conflictAutonomy for AI lords", () => {
    // Switch state 1 to English mainland (culture 2, base 1) where domestic raid is severe violation & honor=75 -> outlawed.
    api.worldContext.pack.states[1]!.culture = 2;
    const illegalRaid = startDomainFeud(1, 2, "undeclared_raid");
    expect(illegalRaid.ok).toBe(true);
    expect(illegalRaid.counterplay).toBe("outlawed");
    expect(getOutlawedUntilYear(1)).toBe(1255);

    // Clear feuds and verify 3-way conflictAutonomy:
    api.simulationContext.extensions.nobility.domainFeuds = [];
    api.worldContext.pack.states[1]!.culture = 1; // Back to German

    // 1. peace: AI does nothing.
    api.worldContext.options.conflictAutonomy = "peace";
    expect(runAiLordWarAnnual(null)).toBe(0);

    // 2. playerDirected: AI never attacks player first (character 11 holds holding 2)...
    api.worldContext.options.conflictAutonomy = "playerDirected";
    expect(runAiLordWarAnnual(11)).toBe(0);
    // ...but may answer the player's own recent feud against it.
    api.simulationContext.extensions.nobility.domainFeuds = [
      {
        id: "player-feud",
        stateId: 1,
        attackerHoldingId: 2,
        defenderHoldingId: 1,
        mode: "formal_feud",
        legalStatus: "legal",
        casusBelli: "border_dispute",
        noticeRemainingDays: 0,
        startedAt: { year: 1249, month: 1, day: 1 },
        warScore: -60,
        plunderTotal: 0,
        crownInterventionStage: "none",
        resolvedYear: 1249
      }
    ];
    expect(runAiLordWarAnnual(11)).toBe(1);
    expect(getDomainFeuds().some(f => f.attackerHoldingId === 1 && f.defenderHoldingId === 2)).toBe(true);
    api.simulationContext.extensions.nobility.domainFeuds = [];

    // 3. autonomous: AI launches feud/foreign action.
    api.worldContext.options.conflictAutonomy = "autonomous";
    expect(runAiLordWarAnnual(11)).toBeGreaterThan(0);
  });
});
