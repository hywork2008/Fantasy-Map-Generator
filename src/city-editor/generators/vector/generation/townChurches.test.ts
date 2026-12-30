import { describe, expect, it } from "vitest";
import { createGridDocument } from "@/city-editor/generators/document";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { polygonArea } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { SettlementGroup } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { vectorCivicLayout } from "./civic";
import { type CivicPlan, civicAngle, civicPlans, PLAIN_CIVIC_PLAN } from "./civicPlan";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { PARISH_CHURCH_PREFIX, parishChurchCount } from "./parishChurches";

const options = { plaza: true, temple: true, burial: "churchyard" as const };
const box = (p: VectorPolygon) => Math.abs(polygonArea(p.outer));

describe("civic plans of walled towns", () => {
  it("keeps the churches within an eighth of a turn of west to east, whatever way the main road runs", () => {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      expect(Math.abs(civicAngle([Math.cos(a), Math.sin(a)]))).toBeLessThanOrEqual(Math.PI / 4 + 1e-9);
    }
  });

  it("lays square, church and churchyard apart from one another in every plan, the square of one size", () => {
    const plans: CivicPlan[] = ["a", "b", "c", "d", "e", "f"].flatMap(seed => civicPlans(seed, [2, 1])),
      plain = vectorCivicLayout(8000, options).specs,
      square = box(plain[0].boundary);
    expect(new Set(plans.map(p => `${p.plaza}:${p.church}:${p.yard}:${p.apart}`)).size).toBeGreaterThan(12);
    for (const plan of plans) {
      const { specs } = vectorCivicLayout(8000, options, plan);
      expect(specs.map(s => s.id)).toEqual(plain.map(s => s.id));
      for (const [i, a] of specs.entries())
        for (const b of specs.slice(i + 1)) expect(regionsOverlap([a.boundary], [b.boundary], 1e-3)).toBe(false);
      expect(box(specs[0].boundary)).toBeGreaterThan(square * 0.85);
      expect(box(specs[0].boundary)).toBeLessThan(square * 1.001);
    }
    expect(vectorCivicLayout(8000, options, PLAIN_CIVIC_PLAN).specs).toEqual(plain);
  });
});

/** A walled medieval settlement's skeleton. */
function town(seed: string, population: number, settlementGroup: SettlementGroup): VectorCityDocument {
  const base = defaultGenerationSettings(),
    settings = {
      ...base,
      historicalPeriod: "highMedieval" as const,
      facilityLayout: "population" as const,
      population: defaultPopulationSettings(population),
      settlementGroup,
      elevationPreset: "flat" as const,
      wallShape: "round" as const,
      config: {
        ...base.config,
        rivers: [],
        features: { ...base.config.features, walls: true, plaza: true, temple: true, citadel: false, port: false }
      }
    },
    input = { seed, settings, frame: createGridDocument({ size: "medium", grid: "voronoi" }).frame, lotOccupancy: 1 },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("editor input expected");
    });
  if (request.task.kind !== "city") throw new Error("city expected");
  return dispatchVectorGeneration(request.source, { kind: "skeleton", settings: request.task.settings }).document;
}
const parishes = (doc: VectorCityDocument) =>
  Object.values(doc.environment!.features).filter(f => f.id.startsWith(PARISH_CHURCH_PREFIX));

describe("parish churches", () => {
  it("counts more in the old towns of England than elsewhere, and none in a small town", () => {
    expect(parishChurchCount(2000, "atlantic", "s")).toBe(0);
    expect(parishChurchCount(12000, "atlantic", "s")).toBeGreaterThan(parishChurchCount(12000, "mediterranean", "s"));
  });

  it("stands them by the streets of a walled city, clear of the roads and of one another", () => {
    const doc = town("churches-1", 8000, "city"),
      found = parishes(doc),
      others = Object.values(doc.environment!.features).filter(f => !found.includes(f));
    expect(found.length).toBeGreaterThan(1);
    for (const f of found) {
      const own = new Set(f.pathIds),
        roads = Object.values(doc.paths).filter(p => p.role === "road" && !own.has(p.id));
      expect(regionsOverlap([f.boundary], roads.map(pathSurface), 1e-2)).toBe(false);
      expect(
        regionsOverlap(
          [f.boundary],
          [...others, ...found.filter(o => o !== f)].map(o => o.boundary),
          1e-2
        )
      ).toBe(false);
      expect(doc.placements[f.placementIds[0]].modelId).toBe("town-church-parish");
    }
  });

  it("leaves a village with its one church in the plain layout", () => {
    const doc = town("churches-1", 700, "village");
    expect(parishes(doc)).toHaveLength(0);
    const ring = doc.environment!.features["feature:civic-church"].boundary.outer;
    expect(ring[0][1]).toBeCloseTo(ring[1][1], 6);
  });
});
