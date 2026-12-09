import { describe, expect, it } from "vitest";
import fixture from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings, ResolvedSettlementGroup } from "@/city-editor/types/generationSettings";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { vectorCompoundBreakdown } from "./breakdown";
import { STOCKADE_FEATURE_ID } from "./tradingPostCompound";

const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

/** A compound of `population` people generated as the panel's Generate city does. */
function compound(
  group: ResolvedSettlementGroup,
  population: number,
  seed: string,
  rivers: boolean,
  descriptor?: BurgSiteDescriptor
) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    ...(descriptor ? { ...vectorHandoffSettings(descriptor), descriptor } : { settlementGroup: group }),
    population: defaultPopulationSettings(population),
    historicalPeriod: "highMedieval"
  } as GenerationSettings;
  settings.config = withPortTargets({
    ...settings.config,
    ...(rivers ? {} : { rivers: [] }),
    features: { ...settings.config.features, walls: true }
  });
  const editorInput = { seed, settings, frame, lotOccupancy: 1 },
    request = vectorCityRequest(
      editorInput,
      { ...defaultVectorCityChoices(editorInput), seed, targetPopulation: population, mode: "medieval-facilities" },
      () => {
        throw new Error("editor input expected");
      }
    );
  return { request, doc: dispatchVectorGeneration(request.source, request.task).document };
}

const checkCompound = (doc: ReturnType<typeof compound>["doc"], population: number) => {
  expect(validateVectorDocument(doc)).toEqual([]);
  expect(doc.urban!.algorithm).toBe("vector-urban-compound-v1");
  expect(doc.fabric).toBeUndefined();
  // No plaza, parish church, churchyard or market cross: none of the town's civic centre.
  expect(Object.keys(doc.environment?.features ?? {}).filter(id => id.startsWith("feature:civic-"))).toEqual([]);
  expect(Object.values(doc.paths).some(p => p.role === "wall")).toBe(false);
  const shares = vectorCompoundBreakdown(doc)!;
  expect(shares.core + shares.annex + shares.support + shares.unplaced + shares.outsideMap).toBe(population);
  expect(() => vectorRenderData(doc)).not.toThrow();
};

describe("caravanserai and trading post compounds (docs/plan/ce-meshless-burg-group-generation.md G4)", () => {
  it.each([
    [60, "cara-60"],
    [400, "cara-400"],
    [800, "cara-800"]
  ])(
    "builds a caravanserai of %i its han without any economy or traffic, unwalled",
    (population, seed) => {
      const { request, doc } = compound("caravanserai", population, seed, false);
      expect(request.task.settings).toMatchObject({ wall: "none", settlementGroup: "caravanserai" });
      checkCompound(doc, population);
      const inns = doc.environment?.inns ?? [];
      expect(inns[0]).toMatchObject({ id: "compound-han-0", kind: "caravanserai" });
      expect(doc.urban!.compound!.entries[0]).toMatchObject({ id: "compound-han-0", role: "caravanseraiMain" });
      if (population >= 800) expect(inns.map(i => i.id)).toContain("compound-han-1");
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
    },
    240000
  );

  it.each([
    [80, "post-80", false],
    [400, "post-400", true],
    [800, "post-800", true]
  ])(
    "builds a trading post of %i its palisaded court, camp and huts (river %s)",
    (population, seed, rivers) => {
      const { request, doc } = compound("trading_post", population, seed, rivers);
      expect(request.task.settings).toMatchObject({ wall: "none", settlementGroup: "trading_post" });
      checkCompound(doc, population);
      const stockade = doc.environment!.features[STOCKADE_FEATURE_ID];
      expect(stockade.kind).toBe("stockade");
      expect(stockade.pieces.filter(p => p.role === "structure").length).toBeGreaterThan(5);
      expect(doc.urban!.compound!.entries[0]).toMatchObject({ id: STOCKADE_FEATURE_ID, role: "stockade" });
      if (rivers) expect(doc.placements["urban:compound:landing"]).toBeDefined();
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      // Its palisade keeps out of the water, and the check that says so sees it (D9).
      expect(detectWallWaterViolations(doc, 2)).toEqual([]);
      const flooded = structuredClone(doc),
        [x0, y0] = stockade.boundary.outer[0];
      flooded.site!.water.push({
        id: "test-sea",
        polygons: [
          {
            outer: [
              [x0 - 200, y0 - 200],
              [x0 + 200, y0 - 200],
              [x0 + 200, y0 + 200],
              [x0 - 200, y0 + 200]
            ],
            holes: []
          }
        ]
      });
      expect(detectWallWaterViolations(flooded, 2).map(v => v.wallId)).toContain(`${STOCKADE_FEATURE_ID}:palisade`);
    },
    240000
  );

  it("lays an FMG trading post reached only by sea a street as its axis, not the roadside village it opened as", () => {
    const descriptor = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
    Object.assign(descriptor.burg, {
      group: "trading_post",
      population: 300,
      walls: false,
      citadel: false,
      plaza: true,
      temple: true,
      port: false
    });
    descriptor.burg.dwellings = Math.ceil(300 / 4.5);
    descriptor.roads = [];
    const { request, doc } = compound("trading_post", 300, "fmg-post", false, descriptor);
    expect(request.source.context.settlementGroup).toBe("trading_post");
    checkCompound(doc, 300);
    expect(Object.values(doc.paths).some(p => p.role === "road")).toBe(true);
    expect(doc.environment!.features[STOCKADE_FEATURE_ID]).toBeDefined();
  }, 240000);
});
