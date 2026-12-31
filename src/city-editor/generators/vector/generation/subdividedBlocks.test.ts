import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { isSimplePolygon, polygonArea } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { makeRng } from "@/city-editor/generators/prng";
import { subdivideBlockIntoBuildings } from "@/city-editor/generators/subdividedBlocks";
import { cellHouseCount, cellHouseRing, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

function generateTown(
  plotFabric: PlotFabric,
  population = 2000,
  facilities = false,
  seed = "subdivided-seed"
): VectorCityDocument {
  const settings = {
    ...defaultGenerationSettings(),
    wallShape: "polygon" as const,
    plotFabric,
    ...(facilities ? { facilityLayout: "population" as const } : {})
  };
  settings.config = {
    ...settings.config,
    features: { ...settings.config.features, walls: true, port: false, shanty: false }
  };
  settings.population = defaultPopulationSettings(population);
  const input = vectorInputFromEditor({
      settings,
      seed,
      frame: { extentMeters: 1200, cityRadiusMeters: 250, blockSizeMeters: 50 },
      lotOccupancy: 1
    }),
    wall = vectorWallChoice(settings, seed, input.context.historicalPeriod ?? "ageOfExploration"),
    skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document;
  return generateVectorUrban(skeleton, {
    ...DEFAULT_VECTOR_URBAN,
    mode: facilities ? "medieval-facilities" : "medieval",
    population,
    plotFabric
  });
}

function insideCoverageRatio(doc: VectorCityDocument): {
  coverage: number;
  houses: number;
  quadShare: number;
} {
  let cellArea = 0;
  let houseArea = 0;
  let houses = 0;
  let quads = 0;
  for (const cell of Object.values(doc.fabric?.cells ?? {})) {
    if (!cell.inside) continue;
    const count = cellHouseCount(cell);
    if (!count) continue;
    cellArea += Math.abs(polygonArea(unpackPoints(cell.ring, cell.origin)));
    for (let i = 0; i < count; i++) {
      const ring = cellHouseRing(cell, i);
      houseArea += Math.abs(polygonArea(ring));
      houses++;
      if (ring.length === 4) quads++;
    }
  }
  return {
    coverage: cellArea > 0 ? houseArea / cellArea : 0,
    houses,
    quadShare: houses > 0 ? quads / houses : 0
  };
}

describe("subdivided plot pattern (gapless line-subdivision 2D prototype)", () => {
  it("partitions irregular convex street blocks with 100% area conservation and quad-dominant lots", () => {
    const blocks: Point[][] = [
      // Irregular trapezoid block
      [
        [0, 0],
        [44, 3],
        [41, 21],
        [-3, 19]
      ],
      // Skewed pentagon block
      [
        [0, 0],
        [30, -2],
        [46, 10],
        [38, 25],
        [2, 22]
      ],
      // Tapered curved-street wedge
      [
        [0, 0],
        [36, 4],
        [32, 16],
        [4, 24]
      ]
    ];

    for (const [idx, block] of blocks.entries()) {
      const lots = subdivideBlockIntoBuildings(
        block,
        { hub: [0, 0], reach: 200, lotArea: 80, rowDepth: 9.8 },
        makeRng(`unit-block-${idx}`)
      );
      expect(lots.length).toBeGreaterThanOrEqual(6);
      const totalBlockArea = Math.abs(polygonArea(block));
      const totalLotArea = lots.reduce((s, l) => s + Math.abs(polygonArea(l.polygon)), 0);
      // Line subdivision leaves zero gaps: sum of lot areas equals block area.
      expect(totalLotArea).toBeCloseTo(totalBlockArea, 4);
      for (const lot of lots) {
        expect(isSimplePolygon(lot.polygon)).toBe(true);
        expect(Math.abs(polygonArea(lot.polygon))).toBeGreaterThanOrEqual(18);
      }
      const quads = lots.filter(l => l.polygon.length === 4).length;
      expect(quads / lots.length).toBeGreaterThanOrEqual(0.7);
    }
  });

  it("generates a valid subdivided town with higher block coverage than compact-v2 and clean serialization", () => {
    const sub = generateTown("subdivided", 2000, false);
    const c2 = generateTown("compact-v2", 2000, false);

    expect(sub.urban!.algorithm).toBe("vector-urban-v76");
    expect(sub.fabric!.algorithm).toBe("vector-urban-v76");
    expect(sub.urban!.report.unplacedDwellings).toBe(0);

    const subStats = insideCoverageRatio(sub);
    const c2Stats = insideCoverageRatio(c2);
    expect(subStats.houses).toBeGreaterThan(100);
    expect(subStats.quadShare).toBeGreaterThan(0.6);
    // Line-subdivided blocks pack significantly tighter inside built cells than rectangular compact-v2.
    // The margin of a town this small moves by a hundredth with where its square and churches lie.
    expect(subStats.coverage).toBeGreaterThan(c2Stats.coverage + 0.07);

    // Round-trip serialization and 2D render-data extraction both succeed.
    expect(() => parseVectorDocument(serializeVectorDocument(sub))).not.toThrow();
    const render = vectorRenderData(sub);
    expect(render.surfaces.some(s => s.houses)).toBe(true);
  });

  it("supports medieval-facilities mode on subdivided towns cleanly", () => {
    const subFac = generateTown("subdivided", 2000, true);
    expect(subFac.urban!.algorithm).toBe("vector-urban-v76");
    expect(subFac.urban!.report.unplacedDwellings).toBe(0);
    expect(() => parseVectorDocument(serializeVectorDocument(subFac))).not.toThrow();
  });
});
