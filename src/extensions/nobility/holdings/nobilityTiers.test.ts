import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCharactersContext,
  getCharacters,
  initCharactersContext
} from "@/extensions/characters/charactersContext";
import { encodeReference } from "@/extensions/characters/reference/model";
import { buildWorldRoster, registerReferenceRosterSync } from "@/extensions/characters/roster/build";
import { validateWorldRoster } from "@/extensions/characters/roster/model";
import { materializeSlots, putOrganization, putRole } from "@/extensions/characters/roster/runtime";
import { clearNobilityContext, initNobilityContext, setHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { classifyHoldingTier, hasNobilityHierarchy, summarizeStateNobilityTiers } from "./nobilityTiers";
import { syncNobilityHoldingsToRoster } from "./rosterProvider";
import type { NobleHolding } from "./types";

vi.mock("@/extensions/characters/personFactory", () => ({
  createPerson: (i: number, culture: number, options: { ageOverride: number; homeStateId: number }) => ({
    i,
    culture,
    name: `Noble ${i}`,
    age: options.ageOverride,
    state: options.homeStateId,
    gender: "male",
    race: 1,
    titles: [],
    pastTitles: [],
    wealth: 0,
    skills: { martial: 50, stewardship: 50 },
    family: { spouses: 0, children: 0, grandchildren: 0, greatGrandchildren: 0, childIds: [], spouseIds: [] }
  })
}));
vi.mock("@/extensions/characters/raceAge", () => ({ resolveRaceAgeProfile: () => ({ maturity: 16, lifespan: 75 }) }));

const baseHolding = (id: number, patch: Partial<NobleHolding> = {}): NobleHolding => ({
  id,
  stateId: 1,
  dignity: "count",
  office: "none",
  tenure: "fief",
  cellIds: [id - 1],
  provinceIds: [1],
  burgIds: [],
  knightFees: 4,
  holderKind: "character",
  hereditary: true,
  frontier: false,
  seatName: `Seat ${id}`,
  seatBurgId: 0,
  ...patch
});

describe("nobility tiers & reference ledger synchronization", () => {
  let api: SimulationExtensionAPI;
  const dispose: (() => void)[] = [];

  beforeEach(() => {
    api = {
      worldContext: {
        seed: "tiers",
        options: { year: 1000, historicalPeriod: "highMedieval" },
        populationRate: 1000,
        urbanization: 1,
        distanceScale: 10,
        pack: {
          states: [
            { i: 0 },
            {
              i: 1,
              name: "Kingdom",
              culture: 1,
              capital: 1,
              form: "Monarchy",
              formName: "Kingdom",
              rural: 500,
              urban: 100
            },
            {
              i: 2,
              name: "Republic",
              culture: 2,
              capital: 2,
              form: "Republic",
              formName: "Republic",
              rural: 100,
              urban: 50
            },
            {
              i: 3,
              name: "Khanate",
              culture: 3,
              capital: 3,
              form: "Monarchy",
              formName: "Khanate",
              rural: 100,
              urban: 20
            }
          ],
          cultures: [
            { i: 0 },
            { i: 1, name: "French", base: 2, race: 1 },
            { i: 2, name: "Italian", base: 3, race: 1 },
            { i: 3, name: "Nomad", base: 16, race: 1 }
          ],
          provinces: [{ i: 0 }, { i: 1, state: 1, name: "Core", burg: 1 }, { i: 2, state: 3, name: "Border", burg: 3 }],
          burgs: [
            { i: 0 },
            { i: 1, state: 1, name: "Capital", population: 10, cell: 0 },
            { i: 2, state: 2, name: "City", population: 10, cell: 1 },
            { i: 3, state: 3, name: "Steppe", population: 5, cell: 2 }
          ],
          cells: {
            i: new Uint16Array([0, 1, 2, 3, 4]),
            c: [[1], [0], [], [4], [3]],
            f: new Uint16Array([1, 1, 1, 1, 1]),
            state: new Uint16Array([1, 1, 1, 1, 1]),
            province: new Uint16Array([1, 1, 1, 1, 1]),
            area: new Uint16Array([20, 10, 10, 5, 5]),
            pop: new Float32Array([30, 80, 10, 5, 1]),
            burg: new Uint16Array([1, 0, 0, 0, 0]),
            h: new Uint8Array([30, 30, 30, 30, 30])
          },
          characters: []
        }
      },
      simulationContext: {
        currentYear: 1000,
        currentMonth: 1,
        currentDay: 1,
        extensions: {
          characters: { characters: [], nextCharacterId: 10 },
          nobility: { holdings: [], rosterHoldingFingerprints: { 1: "frenchTerritorial:highMedieval:0,1,2,3,4" } }
        }
      },
      isExtensionEnabled: () => true,
      events: new EventTarget()
    } as unknown as SimulationExtensionAPI;
    initCharactersContext(api);
    initNobilityContext(api);
  });

  afterEach(() => {
    for (const fn of dispose.splice(0)) fn();
    clearNobilityContext();
    clearCharactersContext();
  });

  it("evaluates hasNobilityHierarchy and classifies all 7 holding tiers with borderCommand priority", () => {
    expect(
      hasNobilityHierarchy({
        stateForm: "Monarchy",
        regime: "frenchTerritorial",
        hasSecularHolding: false,
        hasProvinceRole: false
      })
    ).toBe(true);
    expect(
      hasNobilityHierarchy({ stateForm: "Monarchy", regime: null, hasSecularHolding: false, hasProvinceRole: true })
    ).toBe(true);
    expect(
      hasNobilityHierarchy({
        stateForm: "Republic",
        regime: "italianCommunal",
        hasSecularHolding: true,
        hasProvinceRole: true
      })
    ).toBe(false);
    expect(
      hasNobilityHierarchy({ stateForm: "Anarchy", regime: null, hasSecularHolding: true, hasProvinceRole: true })
    ).toBe(false);

    expect(classifyHoldingTier(baseHolding(1, { dignity: "duke" }))).toBe("duke");
    expect(classifyHoldingTier(baseHolding(2, { dignity: "count", office: "borderCommand" }))).toBe("margrave");
    expect(classifyHoldingTier(baseHolding(3, { dignity: "count", office: "none" }))).toBe("count");
    expect(classifyHoldingTier(baseHolding(4, { dignity: "viscount", office: "none" }))).toBe("viscount");
    expect(classifyHoldingTier(baseHolding(5, { dignity: null, office: "abbotTemporal", holderKind: "abbey" }))).toBe(
      "minorOffice"
    );
    expect(classifyHoldingTier(baseHolding(6, { dignity: "baron" }))).toBe("baron");
    expect(classifyHoldingTier(baseHolding(7, { dignity: "knight" }))).toBe("knight");
    expect(classifyHoldingTier(baseHolding(8, { holderKind: "crown", dignity: null }))).toBeNull();
  });

  it("orders unmaterialized roles deterministically by population desc, area desc, holding id asc and disables baron/knight", () => {
    const holdings: NobleHolding[] = [
      baseHolding(1, { dignity: "duke", cellIds: [2] }),
      baseHolding(2, { dignity: "count", office: "borderCommand", cellIds: [2] }),
      baseHolding(3, { dignity: "count", cellIds: [2], knightFees: 5 }), // pop 10,000, area 1,000
      baseHolding(4, { dignity: "count", cellIds: [1], knightFees: 10 }), // pop 80,000, area 1,000
      baseHolding(5, { dignity: "count", cellIds: [0], knightFees: 20 }), // pop 40,000, area 2,000
      baseHolding(6, { dignity: "viscount", cellIds: [3] }),
      baseHolding(7, { dignity: null, office: "sheriff", cellIds: [] }),
      baseHolding(8, { dignity: "baron", cellIds: [3], knightFees: 3 }),
      baseHolding(9, { dignity: "knight", cellIds: [4], knightFees: 1 })
    ];
    setHoldingsLedger(holdings);
    const roster = buildWorldRoster();
    putOrganization(roster, { id: "state:1", name: "Kingdom", stateId: 1 });
    syncNobilityHoldingsToRoster(roster, 1);

    const summary = summarizeStateNobilityTiers(roster, 1)!;
    expect(summary.hasHierarchy).toBe(true);
    const byBucket = new Map(summary.rows.map(r => [r.bucket, r]));
    expect(byBucket.get("duke")).toMatchObject({ total: 1, unmaterialized: 1, bulkDisabled: false });
    expect(byBucket.get("margrave")).toMatchObject({ total: 1, unmaterialized: 1, bulkDisabled: false });
    expect(byBucket.get("count")!.orderedUnmaterializedRoleIds).toEqual([
      "holding:4:holder",
      "holding:5:holder",
      "holding:3:holder"
    ]);
    expect(byBucket.get("viscount")).toMatchObject({ total: 1, unmaterialized: 1, bulkDisabled: false });
    expect(byBucket.get("minorOffice")).toMatchObject({ total: 1, unmaterialized: 1, bulkDisabled: false });
    expect(byBucket.get("baron")).toMatchObject({
      total: 1,
      unmaterialized: 1,
      bulkDisabled: true,
      orderedUnmaterializedRoleIds: []
    });
    expect(byBucket.get("knight")).toMatchObject({
      total: 1,
      unmaterialized: 1,
      bulkDisabled: true,
      orderedUnmaterializedRoleIds: []
    });
    expect(byBucket.get("knight")!.knightDetails!.knightFees).toBe(55);
    expect(byBucket.get("knight")!.knightDetails!.estimatedGentryHouseholds).toBeGreaterThan(0);

    // Non-European Monarchy counts province roles under the count tier.
    putOrganization(roster, { id: "state:3", name: "Khanate", stateId: 3 });
    putOrganization(roster, { id: "province:2", name: "Border", stateId: 3, parentId: "state:3" });
    putRole(roster, {
      id: "province:2:governor",
      organizationId: "province:2",
      name: "Governor",
      count: 1,
      reason: "Province",
      roleClass: "province_lord",
      primarySkill: "martial",
      entityType: "province",
      entityId: 2,
      landed: true,
      hereditary: true
    });
    const khanateSummary = summarizeStateNobilityTiers(roster, 3)!;
    expect(khanateSummary.hasHierarchy).toBe(true);
    expect(khanateSummary.rows.find(r => r.bucket === "count")).toMatchObject({
      total: 1,
      orderedUnmaterializedRoleIds: ["province:2:governor"]
    });
  });

  it("preserves reference roster seats while syncing and incrementally materializing 55 holdings in master-20261022-v1", () => {
    const refPerson = {
      i: 1,
      culture: 1,
      name: "King Reference",
      age: 40,
      gender: "male" as const,
      state: 1,
      race: 1,
      location: 1,
      wealth: 50,
      titles: [{ title: "King", entityType: "state" as const, entityId: 1, landed: true, startYear: 990 }],
      pastTitles: [],
      family: { spouses: 0, children: 0, grandchildren: 0, greatGrandchildren: 0, childIds: [], spouseIds: [] },
      skills: { diplomacy: 60 }
    };
    api.simulationContext.extensions.characters!.referenceGeneration = encodeReference(
      [refPerson],
      api.simulationContext,
      "ref-hash",
      ["economy.initialization", "nobility.initialization"]
    );
    dispose.push(registerReferenceRosterSync(syncNobilityHoldingsToRoster));

    const holdings = Array.from({ length: 55 }, (_, i) =>
      baseHolding(i + 1, {
        dignity: "count",
        cellIds: [i % 5],
        seatName: `County ${i + 1}`
      })
    );
    setHoldingsLedger(holdings);

    const roster = buildWorldRoster();
    expect(roster.referenceProfile?.id).toBe("master-20261022-v1");
    expect(roster.slots.some(s => s.id === "master:1")).toBe(true);
    expect(roster.roles.filter(r => r.entityType === "holding")).toHaveLength(55);
    validateWorldRoster(roster);

    // Rebuilding keeps synced holdings and never touches reference slots.
    buildWorldRoster();
    expect(roster.roles.filter(r => r.entityType === "holding")).toHaveLength(55);
    expect(roster.slots.find(s => s.id === "master:1")?.retainedCharacterId).toBe(1);

    const summary = summarizeStateNobilityTiers(roster, 1)!;
    const countRow = summary.rows.find(r => r.bucket === "count")!;
    expect(countRow.unmaterialized).toBe(55);

    const first50 = countRow.orderedUnmaterializedRoleIds.slice(0, 50);
    const batch1 = materializeSlots({
      profile: "household-funded-v1",
      organizationId: "state:1",
      roleIds: first50,
      descendants: true,
      limit: 25
    });
    const batch2 = materializeSlots({
      profile: "household-funded-v1",
      organizationId: "state:1",
      roleIds: first50,
      descendants: true,
      limit: 25
    });
    expect(batch1).toHaveLength(25);
    expect(batch2).toHaveLength(25);
    expect(getCharacters()).toHaveLength(50);

    const after = summarizeStateNobilityTiers(roster, 1)!.rows.find(r => r.bucket === "count")!;
    expect(after.materialized).toBe(50);
    expect(after.unmaterialized).toBe(5);
    validateWorldRoster(roster);
  });
});
