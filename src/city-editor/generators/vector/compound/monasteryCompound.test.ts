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
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { HistoricalPeriod } from "@/city-editor/types/primitives";
import { vectorCompoundBreakdown } from "./breakdown";
import { monasteryHouseFor } from "./monasteryCompound";
import { compoundSupportDwellings } from "./support";

const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

/** A monastery of `population` people generated as the panel's Generate city does. */
function monastery(population: number, seed: string, period: HistoricalPeriod, descriptor?: BurgSiteDescriptor) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    ...(descriptor ? { ...vectorHandoffSettings(descriptor), descriptor } : { settlementGroup: "monastery" }),
    population: defaultPopulationSettings(population),
    historicalPeriod: period
  };
  settings.config = withPortTargets({
    ...settings.config,
    rivers: [],
    features: { ...settings.config.features, walls: false }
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

describe("monastery compound (docs/plan/ce-meshless-burg-group-generation.md G3)", () => {
  it("builds every faith and period its religious house (D4)", () => {
    expect(monasteryHouseFor("latinCatholic", "highMedieval")).toEqual({ kind: "abbey", profile: "latin" });
    expect(monasteryHouseFor("orthodox", "highMedieval")).toEqual({ kind: "orthodoxMonastery", profile: "orthodox" });
    expect(monasteryHouseFor("latinCatholic", "classicalAntiquity")).toEqual({
      kind: "orthodoxMonastery",
      profile: "classical"
    });
    expect(monasteryHouseFor("protestant", "ageOfExploration").profile).toBe("protestant");
    expect(monasteryHouseFor("sunni", "highMedieval").profile).toBe("islamic");
    expect(monasteryHouseFor("theravada", "highMedieval").profile).toBe("dharmic");
    expect(monasteryHouseFor("shintoBuddhist", "highMedieval").profile).toBe("eastAsian");
    expect(monasteryHouseFor("draconic", "highMedieval").profile).toBe("folk");
  });

  it.each([
    [50, "mon-50", "highMedieval"],
    [300, "mon-300", "highMedieval"],
    [800, "mon-800", "highMedieval"],
    [300, "mon-classical", "classicalAntiquity"]
  ] as const)(
    "houses a monastery of %i (%s, %s) in its precinct, outer court and huts, with no town",
    (population, seed, period) => {
      const { request, doc } = monastery(population, seed, period),
        u = doc.urban!,
        r = u.report;
      expect(request.task.settings).toMatchObject({ wall: "none", settlementGroup: "monastery" });
      expect(request.task.settings.castle).toBeUndefined();
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(u.algorithm).toBe("vector-urban-compound-v1");
      // One religious house, whatever the town-size rules would have founded.
      const houses = Object.values(doc.environment?.monasteries ?? {});
      expect(houses).toHaveLength(1);
      expect(houses[0].profile).toBe(period === "classicalAntiquity" ? "classical" : "latin");
      // No street blocks, houses, plaza, parish church or churchyard: its graveyard is in its outer court.
      expect(doc.fabric).toBeUndefined();
      expect(Object.keys(doc.environment?.features ?? {}).filter(id => id.startsWith("feature:civic-"))).toEqual([]);
      expect(r.requiredDwellings).toBe(compoundSupportDwellings("monastery", population));
      expect(r.housingBuildings).toBeLessThanOrEqual(8);
      expect(u.compound!.entries.map(e => e.role)).toContain("monasteryInner");
      const shares = vectorCompoundBreakdown(doc)!;
      expect(shares.core + shares.annex + shares.support + shares.unplaced + shares.outsideMap).toBe(population);
      expect(r.unplacedPopulation).toBe(0);
      expect(() => vectorRenderData(doc)).not.toThrow();
    },
    240000
  );

  it("builds an FMG monastery of an Islamic faith a courtyard house, not the roadside village it opened as", () => {
    const descriptor = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
    Object.assign(descriptor.burg, {
      group: "monastery",
      population: 400,
      walls: false,
      citadel: false,
      plaza: false,
      temple: true,
      port: false
    });
    descriptor.burg.dwellings = Math.ceil(400 / 4.5);
    descriptor.civilization = { ...(descriptor.civilization ?? {}), faith: "sunni" } as never;
    const { request, doc } = monastery(400, "fmg-mon", "highMedieval", descriptor);
    expect(request.task.settings).toMatchObject({ wall: "none", settlementGroup: "monastery" });
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.context.settlementGroup).toBe("monastery");
    const [house] = Object.values(doc.environment?.monasteries ?? {});
    expect(house).toMatchObject({ kind: "orthodoxMonastery", profile: "islamic" });
    expect(doc.environment!.features["feature:civic-church"]).toBeUndefined();
    const r = doc.urban!.report;
    expect(r.assignedPopulation + r.coreHousedPopulation! + r.unplacedPopulation + (r.outsideMapPopulation ?? 0)).toBe(
      400
    );
  }, 240000);
});
