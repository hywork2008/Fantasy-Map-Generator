import { describe, expect, it } from "vitest";
import { planCastleTownCell } from "@/city-editor/generators/burgage/castleTownCell";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import {
  japaneseFacilityKind,
  japaneseFacilityRequests,
  japanesePagoda
} from "@/city-editor/generators/japaneseFacilities";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { planGridTown } from "./gridTown";

/** A plot wider than this is a compound of the lord's men; the townspeople's are at most 6 m. */
const COMPOUND_FRONTAGE = 20;

function settlement(
  plotFabric: "jp-castle-town" | "jp-clustered-village",
  population: number,
  seed: string,
  river: boolean
) {
  const settings = {
    ...defaultGenerationSettings(),
    plotFabric,
    historicalPeriod: "lateMedieval" as const,
    settlementGroup: "auto" as const,
    facilityLayout: "population" as const,
    population: defaultPopulationSettings(population)
  };
  settings.config = {
    ...settings.config,
    features: { ...settings.config.features, citadel: true, temple: true, plaza: true },
    rivers: river ? [{ placement: "through", form: "gentle" }] : []
  };
  const input = { seed, settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

/** Every plot's front, in metres. */
const fronts = (doc: VectorCityDocument) =>
  Object.values(doc.fabric!.cells).flatMap(({ plots, origin }) =>
    (plots?.offsets ?? []).map((_, i): { middle: Point; width: number } => {
      const [[ax, ay], [bx, by]] = unpackPoints(plots!.fronts, origin, i * 2, i * 2 + 2);
      return { middle: [(ax + bx) / 2, (ay + by) / 2], width: Math.hypot(bx - ax, by - ay) };
    })
  );
const facilityModels = (doc: VectorCityDocument) =>
  Object.values(doc.placements)
    .map(p => p.modelId)
    .filter(id => /^jp-facility:|^trade-|brewhouse|guild|church|temple/.test(id));

describe("Japanese castle town (docs/plan/ce-meshless-japanese-plot-patterns.md §5.3)", () => {
  it.each([
    [1100, "d", false],
    [3000, "d", true]
  ] as const)(
    "sets compounds and town houses of %i people on the same streets",
    (population, seed, river) => {
      const doc = settlement("jp-castle-town", population, seed, river);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.algorithm).toBe("vector-urban-v80");
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      expect(doc.generation!.settings.wall).toBe("none");

      const all = fronts(doc),
        shared = Object.values(doc.paths)
          .filter(p => p.role === "road")
          .filter(road => {
            const line = samplePath(road).map(s => s.point),
              reach = Math.max(road.width.leftMeters, road.width.rightMeters) + 3,
              on = all.filter(f => nearestOnPolyline(f.middle, line).dist < reach);
            return on.some(f => f.width > COMPOUND_FRONTAGE) && on.some(f => f.width < 7);
          });
      expect(shared.length).toBeGreaterThan(2);

      // No church, guild hall, mill or gallows; its facilities are its own.
      expect(Object.keys(doc.environment?.features ?? {}).filter(id => id.startsWith("feature:civic-"))).toEqual([]);
      expect(Object.keys(doc.environment?.monasteries ?? {})).toEqual([]);
      const models = facilityModels(doc);
      expect(models.length).toBeGreaterThan(10);
      expect(models.filter(id => !japaneseFacilityKind(id))).toEqual([]);
      expect(models).toContain("jp-facility:temple");

      expect(vectorRenderData(doc).surfaces.some(s => s.pieceRole === "plot-wall")).toBe(false);
      expect(JSON.stringify(parseVectorDocument(serializeVectorDocument(doc)))).toBe(JSON.stringify(doc));
    },
    60000
  );

  it("cuts a block into two rows, each of compounds and alleys of small plots", () => {
    const block: Point[] = [
        [0, 0],
        [180, 0],
        [180, 120],
        [0, 120]
      ],
      cell = planCastleTownCell(block, { seed: "cell", fronts: [0, 1, 2, 3], compoundShare: 0.5 }),
      none = planCastleTownCell(block, { seed: "cell", fronts: [0, 1, 2, 3], compoundShare: 0 });
    expect(cell.compounds.length).toBeGreaterThan(0);
    expect(cell.houses.length).toBeGreaterThan(20);
    expect(cell.lanes.length).toBeGreaterThan(0);
    for (const p of cell.compounds) expect(p.frontageMeters).toBeGreaterThan(COMPOUND_FRONTAGE);
    expect(none.compounds).toEqual([]);
    expect(none.houses.length).toBeGreaterThan(cell.houses.length);
  });

  it("starts from another block where the first one is shut in", () => {
    // Channels on every side of the quarter block nearest the centre; the ground beyond them is free.
    const channel = (x0: number, y0: number, x1: number, y1: number) => ({
        outer: [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1]
        ] as Point[],
        holes: []
      }),
      { patches } = planGridTown({
        seed: "shut-in",
        hub: [0, 0],
        roads: [],
        rivers: [],
        water: [
          channel(-30, -90, -10, 30),
          channel(100, -90, 120, 30),
          channel(-30, 10, 120, 30),
          channel(-30, -90, 120, -70)
        ],
        reserved: [],
        areaMeters2: 150000,
        halfExtentMeters: 900
      });
    expect(patches.reduce((n, p) => n + p.areaMeters2, 0)).toBeGreaterThanOrEqual(150000);
  });
});

describe("Japanese facilities (docs/plan/ce-meshless-japanese-plot-patterns.md §6.1)", () => {
  it("gives a village a temple, shrine, smith and brewer, and a town its trades", () => {
    const kinds = (population: number, port = false) =>
      japaneseFacilityRequests(population, { port }).map(r => japaneseFacilityKind(r.asset.id));
    expect(kinds(60)).toEqual([]);
    expect(kinds(400).sort()).toEqual(["brewery", "forge", "shrine", "village-temple"]);
    expect(kinds(3000)).toEqual(expect.arrayContaining(["temple", "main-shrine", "meeting-hall", "shop", "forge"]));
    expect(kinds(3000, true).length).toBeGreaterThan(kinds(3000).length);
    // One guardian shrine to a town, its quarters' smaller ones besides; a village keeps its small one.
    for (const shallow of [false, true])
      expect(
        japaneseFacilityRequests(7000, { port: false, shallow })
          .map(r => japaneseFacilityKind(r.asset.id)!)
          .filter(kind => kind.endsWith("shrine"))
      ).toEqual([shallow ? "town-shrine" : "main-shrine", "shrine"]);
    const ids = japaneseFacilityRequests(15000, { port: true }).map(r => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives pagodas by a town's standing and people (docs/plan/ce-meshless-japanese-pagodas.md §3)", () => {
    const pagodas = (population: number, options: Partial<Parameters<typeof japaneseFacilityRequests>[1]> = {}) =>
      japaneseFacilityRequests(population, { port: false, ...options }).flatMap(
        r => japanesePagoda(japaneseFacilityKind(r.asset.id)) ?? []
      );
    expect(pagodas(2999)).toEqual([]);
    expect(pagodas(3000)).toEqual(["three"]);
    expect(pagodas(1500, { standing: "seat" })).toEqual(["three"]);
    expect(pagodas(5000, { standing: "seat" })).toEqual(["three"]);
    expect(pagodas(8000, { standing: "seat" })).toEqual(["five"]);
    expect(pagodas(5000, { standing: "capital", shallow: true })).toEqual(["five", "three"]);
    expect(pagodas(15000, { standing: "temple-town", shallow: true })).toEqual([]);
    expect(pagodas(900, { road: true, standing: "capital" })).toEqual([]);
    // They are among the town's temples, not besides them.
    const temples = (standing: "town" | "temple-town") =>
      japaneseFacilityRequests(8000, { port: false, standing }).filter(r => /hall:temple/.test(r.id)).length;
    expect(temples("town")).toBe(temples("temple-town"));
  });

  it("stands a village's leading man on the widest homestead, with its temple and shrine", () => {
    const doc = settlement("jp-clustered-village", 400, "d", false);
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    expect(fronts(doc).filter(f => f.width > 46)).toHaveLength(1);
    expect(facilityModels(doc)).toEqual(expect.arrayContaining(["jp-facility:village-temple", "jp-facility:shrine"]));
  }, 60000);
});
