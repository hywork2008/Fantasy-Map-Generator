import { beforeAll, describe, expect, it } from "vitest";
import type { TreeSpecies } from "@/buildings/landscape/treeSpecies";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { vectorUrbanFingerprint } from "@/city-editor/generators/vector/generation/urbanState";
import { vectorWallChoice } from "@/city-editor/generators/vector/generation/wallShape";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorRenderData } from "./renderData";

/** A town of 2,000 people with its facilities, in a biome. */
function town(plotFabric: PlotFabric, walls: boolean): VectorCityDocument {
  const seed = "town-trees",
    settings = {
      ...defaultGenerationSettings(),
      wallShape: "polygon" as const,
      plotFabric,
      facilityLayout: "population" as const,
      biomeKey: "temperateDeciduousForest"
    };
  settings.config = {
    ...settings.config,
    rivers: [],
    features: { ...settings.config.features, walls, port: false, shanty: false }
  };
  settings.population = defaultPopulationSettings(2000);
  const input = vectorInputFromEditor({
      settings,
      seed,
      frame: { extentMeters: 800, cityRadiusMeters: 200, blockSizeMeters: 50 },
      lotOccupancy: 1
    }),
    wall = vectorWallChoice(settings, seed, input.context.historicalPeriod ?? "lateMedieval"),
    skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document;
  return generateVectorUrban(skeleton, {
    ...DEFAULT_VECTOR_URBAN,
    mode: "medieval-facilities",
    population: 2000,
    plotFabric
  });
}

/** The same finished town under another biome. */
function inBiome(source: VectorCityDocument, biomeKey: string): VectorCityDocument {
  const doc = structuredClone(source);
  Object.assign(doc.context.requestedSettings!, { biomeKey });
  doc.urban!.adoptedFingerprint = vectorUrbanFingerprint(doc);
  return doc;
}
const planted = (doc: VectorCityDocument) => vectorRenderData(doc, "housing").townTrees ?? [];
const isOpen = (tree: { id: string }) => tree.id.startsWith("town-tree:");

describe("the town's own trees (docs/plan/ce-meshless-town-trees.md)", () => {
  let burgage: VectorCityDocument, strips: VectorCityDocument;
  beforeAll(() => {
    burgage = town("burgage", true);
    strips = town("jp-strip-town", false);
  });

  it("gives each garden its own number of trees, some none, and no common place for them", () => {
    const trees = planted(burgage).filter(t => t.id.includes(":cell:") && !isOpen(t)),
      byPlot = Map.groupBy(trees, t => t.id.replace(/\.\d+$/, "")),
      counts = new Set([...byPlot.values()].map(own => own.length));
    expect(byPlot.size).toBeGreaterThan(30);
    expect(counts.size).toBeGreaterThan(2);
    const plots = Object.values(burgage.fabric!.cells).reduce((n, c) => n + (c.plots?.offsets.length ?? 0), 0);
    expect(byPlot.size).toBeLessThan(plots * 0.8);
    // No kind of tree fills the gardens: nineteen in twenty were apples once.
    const kinds = Map.groupBy(trees, t => t.species);
    expect(kinds.size).toBeGreaterThan(3);
    for (const own of kinds.values()) expect(own.length).toBeLessThan(trees.length * 0.5);
  });

  it("plants the open ground, clear of buildings, roads, squares and the walls", () => {
    for (const doc of [burgage, strips]) {
      const data = vectorRenderData(doc, "housing"),
        open = data.townTrees!.filter(isOpen),
        blocks = data.surfaces.filter(s => s.kind === "block").flatMap(s => s.polygons),
        taken = data.surfaces
          .filter(s => ["building", "road", "junction", "wall"].includes(s.kind) || s.featureKind === "market")
          .flatMap(s => s.polygons),
        walls = data.paths.filter(p => p.role === "wall").map(p => samplePath(p).map(s => s.point));
      expect(open.filter(t => blocks.some(b => pointInPolygon(t.point, b.outer))).length).toBeGreaterThan(40);
      for (const { point } of data.townTrees!)
        expect(
          taken.some(p => pointInPolygon(point, p.outer) && !p.holes.some(hole => pointInPolygon(point, hole)))
        ).toBe(false);
      for (const { point } of open)
        for (const wall of walls) expect(nearestOnPolyline(point, wall).dist).toBeGreaterThan(10.9);
    }
  });

  it("stands trees on the plots of the shops too", () => {
    for (const doc of [burgage, strips]) {
      const shops = Object.values(doc.placements).filter(p => /^trade-workhome\.|^jp-facility:shop$/.test(p.modelId)),
        roomy = shops.filter(p => Math.abs(polygonArea(p.site.outer)) > 200),
        owners = new Set(planted(doc).map(t => t.ownerId));
      expect(roomy.length).toBeGreaterThan(5);
      expect(roomy.filter(p => owners.has(p.id)).length).toBeGreaterThan(roomy.length * 0.3);
    }
  });

  it("takes the trees from the biome, and in a Japanese town from its own flora without firs", () => {
    const kinds = (doc: VectorCityDocument) => new Set<TreeSpecies>(planted(doc).map(t => t.species));
    expect(kinds(burgage)).toContain("european_beech");
    expect(kinds(inBiome(burgage, "mediterraneanWoodlandScrub"))).toContain("olive");
    expect(planted(inBiome(burgage, "tundra"))).toEqual([]);
    for (const biome of ["temperateDeciduousForest", "montaneForest", "temperateConiferousForest"]) {
      const own = kinds(inBiome(strips, biome));
      expect(own).toContain("japanese_maple");
      for (const fir of ["silver_fir", "norway_spruce", "western_red_cedar", "domestic_apple"] as const)
        expect(own).not.toContain(fir);
    }
  });

  it("puts every tree back where it was", () => {
    expect(planted(burgage)).toEqual(planted(structuredClone(burgage)));
  });
});
