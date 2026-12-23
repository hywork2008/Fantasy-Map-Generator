import { describe, expect, it } from "vitest";
import fixture from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { miningTownProgramme, miningWorkCounts } from "@/city-editor/generators/miningTownProgramme";
import { buildPopulationFacilityRequests } from "@/city-editor/generators/populationFacilityRequests";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { sanitizeBurgSiteEconomy } from "@/city-editor/generators/site/burgSiteEconomy";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { vectorHandoffSettings } from "./handoffSettings";
import { fmgSettlementGroup } from "./settlementGroup";

const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

/** A mining town generated as Generate city does, asked for in the general mode. */
function town(population: number, seed: string, options: { rivers?: boolean; descriptor?: BurgSiteDescriptor }) {
  const { descriptor } = options;
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    ...(descriptor
      ? { ...vectorHandoffSettings(descriptor), descriptor }
      : { settlementGroup: "mining_town", plotFabric: "compact-medium" }),
    population: defaultPopulationSettings(population),
    historicalPeriod: "highMedieval"
  };
  settings.config = {
    ...settings.config,
    ...(options.rivers ? {} : { rivers: [] }),
    features: { ...settings.config.features, walls: false, citadel: false }
  };
  const input = { seed, settings, frame, lotOccupancy: 1 },
    request = vectorCityRequest(input, { ...defaultVectorCityChoices(input), mode: "medieval" }, () => {
      throw new Error("editor input expected");
    });
  return { request, doc: dispatchVectorGeneration(request.source, request.task).document };
}

const works = (doc: VectorCityDocument, kind = "[a-z]+") =>
  Object.values(doc.placements).filter(p => new RegExp(`:mine:${kind}:`).test(p.id));

function checkWorks(doc: VectorCityDocument) {
  expect(validateVectorDocument(doc)).toEqual([]);
  expect(() => vectorRenderData(doc)).not.toThrow();
  for (const kind of ["shaft", "dressing", "smelting", "charcoal"])
    expect(works(doc, kind).length, kind).toBeGreaterThan(0);
  const placed = works(doc),
    water = allVectorWater(doc),
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => pathSurface(p));
  for (const [i, p] of placed.entries()) {
    expect(regionsOverlap([p.site], [...water, ...roads], 1e-4), p.id).toBe(false);
    for (const q of placed.slice(i + 1))
      expect(regionsOverlap([p.site], [q.site], 1e-4), `${p.id} ${q.id}`).toBe(false);
  }
}

describe("mining town (docs/plan/ce-meshless-mining-town.md)", () => {
  it("takes its crews from the economy, and never more hands than the town has adults", () => {
    const economy = {
      mining: { mines: [{ type: "skarn", commodities: ["iron"], crewPeople: 300 }], smelters: [{ crewPeople: 200 }] }
    };
    expect(miningTownProgramme(1000, economy)).toEqual({ mineCrew: 300, smelterCrew: 200 });
    const short = miningTownProgramme(500, economy);
    expect(short.mineCrew + short.smelterCrew).toBeCloseTo(335);
    // Without an economy half the people work, as FMG founds the town.
    const alone = miningTownProgramme(1000);
    expect(alone.mineCrew + alone.smelterCrew).toBeCloseTo(500);
    expect(Math.min(...Object.values(miningWorkCounts({ mineCrew: 1, smelterCrew: 0 })))).toBe(1);
  });

  it("asks for works and a trade mix of its own, not a common town's", () => {
    const options = { period: "highMedieval", port: false },
      common = buildPopulationFacilityRequests(3000, options).requests,
      mining = buildPopulationFacilityRequests(3000, { ...options, mining: miningTownProgramme(3000) }).requests,
      count = (list: typeof common, key: string) => list.filter(r => r.id.includes(key)).length;
    expect(count(common, ":mine:")).toBe(0);
    expect(count(mining, ":mine:")).toBeGreaterThan(20);
    expect(count(mining, ":smithing:")).toBeGreaterThan(count(common, ":smithing:"));
    expect(count(mining, ":weaving:")).toBeLessThan(count(common, ":weaving:"));
    expect(count(mining, ":goldsmithing:")).toBe(0);
    expect(count(mining, ":guild:")).toBe(1);
  });

  it("keeps the mines and furnaces FMG hands over, and drops malformed ones", () => {
    const raw = {
      version: 1,
      guilds: [],
      mining: {
        mines: [{ type: "skarn", commodities: ["iron", 3], crewPeople: 312.4 }, { crewPeople: "many" }],
        smelters: [{ crewPeople: 40 }, null]
      }
    };
    expect(sanitizeBurgSiteEconomy(raw)?.mining).toEqual({
      mines: [{ type: "skarn", commodities: ["iron"], crewPeople: 312 }],
      smelters: [{ crewPeople: 40 }]
    });
    expect(sanitizeBurgSiteEconomy({ ...raw, mining: { mines: [], smelters: [] } })?.mining).toBeUndefined();
  });

  it("builds a standalone mining town with its works, whatever building generation was asked for", () => {
    const { request, doc } = town(1200, "mine-1200", {});
    expect(request.task.urban.mode).toBe("medieval-facilities");
    expect(doc.context.settlementGroup).toBe("mining_town");
    checkWorks(doc);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
  }, 120000);

  it("sets the smelting houses of a river town nearer the water than its shafts", () => {
    const { doc } = town(2400, "mine-river", { rivers: true });
    checkWorks(doc);
    const water = allVectorWater(doc).flatMap(w => w.outer),
      gap = (kind: string) => {
        const list = works(doc, kind).map(p =>
          Math.min(...water.map(q => Math.hypot(q[0] - p.position[0], q[1] - p.position[1])))
        );
        return list.reduce((n, d) => n + d, 0) / list.length;
      };
    expect(gap("smelting")).toBeLessThan(gap("shaft"));
  }, 120000);

  it("opens an FMG mining town as one, its works counted from FMG's crews", () => {
    const descriptor = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
    Object.assign(descriptor.burg, {
      group: "mining_town",
      population: 1000,
      walls: false,
      citadel: false,
      port: false
    });
    descriptor.burg.dwellings = Math.ceil(1000 / 4.5);
    descriptor.economy = {
      ...(descriptor.economy ?? {
        version: 1,
        year: 1300,
        commerce: { rank: 0, marketCenter: false, merchantHouse: null, mint: false, caravanArrivalRank: 0 },
        guilds: [],
        storage: [],
        facilities: [],
        tradePartners: []
      }),
      mining: { mines: [{ type: "skarn", commodities: ["iron"], crewPeople: 180 }], smelters: [{ crewPeople: 120 }] }
    };
    expect(fmgSettlementGroup(descriptor)).toBe("mining_town");
    const { doc } = town(1000, "fmg-mine", { descriptor });
    expect(validateVectorDocument(doc)).toEqual([]);
    const unplaced = doc.urban!.report.unplacedFacilities.filter(f => f.id.includes(":mine:"));
    // 3 shafts, 2 dressing floors, 3 smelting houses, 2 barns.
    expect(works(doc).length + unplaced.length).toBe(10);
  }, 120000);
});
