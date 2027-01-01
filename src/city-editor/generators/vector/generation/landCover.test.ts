import { beforeAll, describe, expect, it } from "vitest";
import goth from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { windmillSweep } from "@/city-editor/generators/vector/landmark";
import { validateVectorLandUse } from "@/city-editor/generators/vector/landUse";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { LandCoverSettings } from "@/city-editor/types/contracts/landCover";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandUseKind } from "@/city-editor/types/vector/landUse";
import { vectorCountryside } from "./forest";
import { vectorJapaneseFields } from "./furlongs";
import { vectorInputFromDescriptor } from "./input";
import { chosenLandCover, resolveLandCover } from "./landCover";
import { createLandGrid } from "./landGrid";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban, vectorUrbanLandUse, withVectorLandUse } from "./urban";
import { townSiteLand } from "./villageMoatLand";

const FIELDS: readonly VectorLandUseKind[] = ["arable", "paddy", "meadow", "pasture"];
const descriptor = goth.descriptor as unknown as BurgSiteDescriptor;
const total = (regions: Parameters<typeof regionArea>[0][]) => regions.reduce((n, r) => n + regionArea(r), 0);
const zone = (doc: VectorCityDocument, kind: VectorLandUseKind) =>
  doc.environment?.landUse?.zones.find(z => z.kind === kind)?.regions ?? [];

describe("woods and farmland beyond a town (docs/plan/ce-meshless-woods-and-fields.md)", () => {
  let town: VectorCityDocument;
  beforeAll(() => {
    const d = structuredClone(descriptor);
    d.biome = { id: 0, key: "temperateDeciduousForest", name: "Forest", color: "#000" };
    const input = vectorInputFromDescriptor(d);
    input.context.requestedSettings = defaultGenerationSettings();
    const skeleton = generateVectorSkeleton(input, {
      ...DEFAULT_VECTOR_GENERATION,
      seed: "woods",
      wall: "ellipse"
    }).document;
    town = generateVectorUrban(skeleton, {
      ...DEFAULT_VECTOR_URBAN,
      population: descriptor.burg.population,
      lotOccupancy: 1
    });
  });
  const laid = (landCover?: LandCoverSettings, settings: Partial<GenerationSettings> = {}) => {
    const doc = structuredClone(town);
    Object.assign(doc.context.requestedSettings!, settings, landCover ? { landCover } : {});
    return withVectorLandUse(doc, vectorUrbanLandUse(doc));
  };
  const shareOfWood = (doc: VectorCityDocument) =>
    total(zone(doc, "grove")) / total([...zone(doc, "grove"), ...FIELDS.flatMap(kind => zone(doc, kind))]);

  it("farms the share asked for, to either end", () => {
    for (const farmland of [0, 30, 60, 90, 100]) {
      const doc = laid({ version: 1, kind: "mixed", farmland });
      expect(validateVectorLandUse(doc)).toEqual([]);
      expect(Math.abs(shareOfWood(doc) - (1 - farmland / 100))).toBeLessThan(0.03);
    }
    expect(zone(laid({ version: 1, kind: "mixed", farmland: 100 }), "grove")).toEqual([]);
    expect(FIELDS.flatMap(kind => zone(laid({ version: 1, kind: "mixed", farmland: 0 }), kind))).toEqual([]);
  });

  it("leaves the biome's own ground bare of both", () => {
    const use = laid({ version: 1, kind: "natural" }).environment!.landUse!;
    expect(use.furlongs).toBeUndefined();
    expect(use.zones.map(z => z.kind).filter(kind => kind === "grove" || FIELDS.includes(kind))).toEqual([]);
    expect(use.zones.some(z => z.kind === "wild")).toBe(true);
  });

  it("keeps the woods off the land easiest to farm, and every field within an easy way of the town", () => {
    for (const pattern of ["auto", "riverside", "scattered", "blocks", "outer", "side"] as const) {
      const doc = laid({ version: 1, kind: "mixed", farmland: 80, pattern }),
        grid = createLandGrid(doc, vectorCountryside(doc, doc.urban!.domain), [
          ...townSiteLand(doc),
          ...doc.urban!.domain
        ]),
        wood = grid.covered(zone(doc, "grove")),
        fields = grid.covered(FIELDS.flatMap(kind => zone(doc, kind))),
        free = grid.toil(),
        round = grid.toil(wood),
        easiest = [...grid.land].sort((a, b) => free[a] - free[b]).slice(0, Math.floor(grid.land.length / 4));
      expect(easiest.filter(i => wood[i]).length / easiest.length).toBeLessThan(0.03);
      const tilled = grid.land.filter(i => fields[i] && free[i] < Infinity);
      expect(tilled.filter(i => round[i] > free[i] * 1.5 + 60).length / tilled.length).toBeLessThan(0.01);
    }
  });

  it("keeps the woods off roads, the town and the windmills' sails", () => {
    const doc = laid({ version: 1, kind: "mixed", farmland: 0 }),
      kept = [
        ...doc.site!.domain,
        ...Object.values(doc.paths)
          .filter(p => p.role === "road")
          .map(pathSurface),
        ...(doc.environment?.landmarks?.windmills ?? []).map(m => ({ outer: windmillSweep(m), holes: [] }))
      ];
    expect(total(regionBoolean(zone(doc, "grove"), kept, "intersection"))).toBeLessThan(1);
  });

  // A castle town of 5,000 had neither woods nor fields: its fields, cut up by the woods, were too many to save.
  it("lays no more Japanese fields than a document holds, however the woods cut them up", () => {
    const side = 1900,
      square = (x: number, y: number, d: number): Point[] => [
        [x, y],
        [x + d, y],
        [x + d, y + d],
        [x, y + d]
      ],
      ground = {
        outer: square(-side / 2, -side / 2, side),
        holes: Array.from({ length: 196 }, (_, i) =>
          square(((i % 14) - 7) * 130 + 20, (Math.floor(i / 14) - 7) * 130 + 20, 60).reverse()
        )
      },
      fields = (["dry", "paddy"] as const).map(kind => vectorJapaneseFields(kind, [ground], [], "woods", [0, 0]));
    expect(fields[0].length).toBeGreaterThan(50);
    expect(fields[0].length + fields[1].length).toBeLessThanOrEqual(512);
    expect(fields.flat().reduce((n, f) => n + f.strips.length, 0)).toBeLessThanOrEqual(8000);
  });

  it("reads the older forest modes as the ends of the share, and decides the rest by the seed", () => {
    const forest = (mode: "legacy" | "farmland" | "surroundings") =>
      chosenLandCover({ forestSettings: { version: 1, mode, density: "standard" } }).farmland;
    expect([forest("surroundings"), forest("farmland"), forest("legacy")]).toEqual([0, 100, undefined]);
    const own = (seed: string, plotFabric?: GenerationSettings["plotFabric"]) =>
        resolveLandCover({ plotFabric }, { seed, landClass: "temperate", river: false }),
      towns = Array.from({ length: 40 }, (_, i) => own(`t${i}`));
    for (const { farmland, asked } of towns) {
      expect(asked).toBe(false);
      expect(farmland).toBeGreaterThanOrEqual(85);
      expect(farmland).toBeLessThanOrEqual(93);
    }
    expect(own("a", "jp-strip-town").farmland).toBeLessThanOrEqual(88);
    expect(own("a")).toEqual(own("a"));
    expect(new Set(towns.map(t => JSON.stringify(t.weights))).size).toBe(40);
    // No pattern of a river where there is none.
    expect(towns.every(t => t.weights.river === 0)).toBe(true);
  });
});
