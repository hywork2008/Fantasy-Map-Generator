import { describe, expect, it } from "vitest";
import { createCourtyardLodging } from "@/buildings/facilities/siteFacilities";
import { createCastleAssembly } from "@/buildings/fortresses/castleKit";
import { createMonastery, monasteryPreviewPlan } from "@/buildings/monasteries/friary";
import { placementDefinition } from "@/buildings/placementModels";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { vectorStockadeAssembly } from "@/city-editor/generators/vector/compound/stockadeAssembly";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { GenerationSettings, SettlementGroup } from "@/city-editor/types/generationSettings";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";

const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

function city(
  settlementGroup: SettlementGroup,
  population: number,
  seed: string,
  features: Partial<GenerationSettings["config"]["features"]> = {}
) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup,
    population: defaultPopulationSettings(population),
    historicalPeriod: "highMedieval"
  };
  settings.config = withPortTargets({
    ...settings.config,
    rivers: [],
    features: { ...settings.config.features, ...features }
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

const names = (model: CityStructureMeshes) => {
  const found = new Set<string>();
  model.group.traverse(o => found.add(o.name));
  model.dispose();
  return found;
};

describe("the town and village groups set apart (docs/plan/ce-meshless-burg-group-generation.md §5.2.5, G5)", () => {
  it("lays a hamlet one row of tofts along its roads, without a green, back lane, plaza or shanty", () => {
    const { request, doc } = city("hamlet", 80, "hamlet-80", { walls: false, shanty: true });
    expect(request.task.urban.plotFabric).toBe("burgage-village");
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.context.settlementGroup).toBe("hamlet");
    expect(doc.environment?.features["feature:civic-plaza"]).toBeUndefined();
    expect(doc.urban!.parks ?? []).toEqual([]);
    expect(Object.keys(doc.paths).some(id => id.includes(":back"))).toBe(false);
    expect(Object.keys(doc.fabric?.districts ?? {}).some(id => id.includes(":t2:"))).toBe(false);
    expect(doc.urban!.districts.some(d => d.ward === "shanty")).toBe(false);
    expect(doc.urban!.report.placedFacilities).toBeLessThanOrEqual(1);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
  }, 240000);

  it("gives a capital without its castle a wider plaza, a large church and a palace on the plaza", () => {
    const capital = city("capital", 2000, "capital-2000", { citadel: false, walls: true }).doc,
      town = city("town", 2000, "capital-2000", { citadel: false, walls: true }).doc;
    expect(validateVectorDocument(capital)).toEqual([]);
    const side = (d: typeof capital) => {
      const xs = d.environment!.features["feature:civic-plaza"].boundary.outer.map(p => p[0]);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(side(capital)).toBeGreaterThan(side(town) * 1.3);
    expect(capital.placements["civic:church"].modelId).toBe("town-church-large");
    expect(town.placements["civic:church"].modelId).toBe("town-church-parish");
    expect(capital.environment!.features["feature:civic-palace"].kind).toBe("palace");
    expect(capital.placements["civic:palace"].modelId).toBe("medieval-town-hall");
    expect(town.environment!.features["feature:civic-palace"]).toBeUndefined();
  }, 240000);
});

describe("the compounds' 3D (docs/plan/ce-meshless-burg-group-generation.md G5)", () => {
  it("draws the camp, hut, corral and landing models CE places", () => {
    for (const id of [
      "compound-facility.barracks",
      "compound-facility.tent",
      "compound-facility.trader-tent",
      "compound-hut.cottage",
      "compound-facility.trading-hut",
      "compound-facility.corral",
      "compound-facility.landing"
    ])
      for (const level of ["low", "high"] as const) {
        const definition = placementDefinition(id, level);
        expect(definition, `${id}:${level}`).not.toBeNull();
        const model = definition!.create();
        expect(model.pickables.length).toBeGreaterThan(0);
        model.dispose();
      }
  });

  it("draws a trading post's palisade with the castle kit's timber wall, watch towers and buildings", () => {
    const { doc } = city("trading_post", 400, "post-3d", { walls: false });
    const stockade = vectorStockadeAssembly(doc)!;
    expect(stockade.input.walls[0]).toMatchObject({ material: "timber", closed: true });
    expect(stockade.input.towers.map(t => t.kind)).toEqual(["watch", "watch", "watch", "watch"]);
    expect(stockade.input.buildings.map(b => b.kind)).toContain("barracks");
    expect(stockade.input.gates).toHaveLength(1);
    const parts = names(createCastleAssembly(stockade.input));
    expect(parts.size).toBeGreaterThan(3);
  }, 240000);

  it("sets a kiosk over a basin in a caravanserai's summer court", () => {
    const parts = names(
      createCourtyardLodging({
        kind: "caravanserai",
        width: 55,
        depth: 50,
        courtWidth: 40,
        courtDepth: 35,
        entranceWidth: 3.2,
        stableSpaces: 30,
        earthen: true
      })
    );
    expect(parts.has("kiosk-dome")).toBe(true);
    expect(parts.has("court-basin")).toBe(true);
  });

  it("crowns a religious house of another faith on the Orthodox plan with its own dome, never the Orthodox cross", () => {
    const plan = monasteryPreviewPlan("orthodoxMonastery");
    const orthodox = names(createMonastery(plan)),
      islamic = names(createMonastery({ ...plan, profile: "islamic" })),
      dharmic = names(createMonastery({ ...plan, profile: "dharmic" }));
    expect(orthodox.has("orthodox-cross-upright")).toBe(true);
    expect(islamic.has("orthodox-cross-upright")).toBe(false);
    expect(islamic.has("crescent-finial")).toBe(true);
    expect(islamic.has("minaret-shaft")).toBe(true);
    expect(dharmic.has("stupa-spire-ring")).toBe(true);
  });
});
