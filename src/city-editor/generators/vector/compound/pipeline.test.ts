import { describe, expect, it, vi } from "vitest";
import { dispatchVectorGeneration, vectorGenerationEngine } from "@/city-editor/generators/vector/generation/dispatch";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN } from "@/city-editor/generators/vector/generation/urban";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { containsRegion, regionArea, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRecipe } from "@/city-editor/services/io/vector/share";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { vectorCompoundBreakdown } from "./breakdown";
import {
  compoundSupportDwellings,
  compoundSupportPopulation,
  generateVectorCompound,
  type VectorCompoundPlanner
} from "./pipeline";

// The dispatcher sends the monastery and the caravanserai to the compound engine here (plan §4.0, M2).
vi.mock("@/city-editor/generators/vector/generation/settlementGroup", async original => ({
  ...(await original<typeof import("@/city-editor/generators/vector/generation/settlementGroup")>()),
  COMPOUND_ENABLED_GROUPS: new Set(["monastery", "caravanserai"]),
  usesCompoundEngine: (group: string | undefined) => group === "monastery" || group === "caravanserai"
}));

const square = (c: Point, half: number): VectorPolygon => ({
  outer: [
    [c[0] - half, c[1] - half],
    [c[0] + half, c[1] - half],
    [c[0] + half, c[1] + half],
    [c[0] - half, c[1] + half]
  ],
  holes: []
});

/** A free 10 m square beside a road, `near` the centre or far from it, with its entrance on that road. */
function besideRoad(doc: VectorCityDocument, taken: VectorPolygon[], near: boolean) {
  const domain = doc.site!.domain,
    water = allVectorWater(doc),
    lines = Object.values(doc.paths)
      .filter(p => p.role !== "wall")
      .map(p => samplePath(p).map(s => s.point)),
    clear = (p: Point) => lines.every(line => line.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > 16));
  const spots = Object.values(doc.paths)
    .filter(p => p.role === "road" && p.source.kind === "curve")
    .flatMap(path =>
      (path.source.kind === "curve" ? path.source.segments : []).flatMap(segment =>
        [0.1, 0.3, 0.5, 0.7, 0.9].flatMap(t =>
          [1, -1].map(side => {
            const anchor = { pathId: path.id, segmentId: segment.id, t },
              at = evaluateAnchor(path, anchor),
              d = evaluateAnchor(path, anchor, true),
              length = Math.hypot(d[0], d[1]) || 1,
              normal: Point = [(-d[1] / length) * side, (d[0] / length) * side],
              center: Point = [at[0] + normal[0] * 22, at[1] + normal[1] * 22];
            return { anchor, at, normal, center };
          })
        )
      )
    )
    .sort((a, b) => (Math.hypot(...a.center) - Math.hypot(...b.center)) * (near ? 1 : -1));
  for (const spot of spots) {
    const site = square(spot.center, 6);
    if (
      site.outer.every(p => containsRegion(domain, p)) &&
      clear(spot.center) &&
      !regionsOverlap([site], water, 1e-5) &&
      !regionsOverlap([site], [...taken, ...Object.values(doc.placements).map(p => p.site)], 1e-5)
    )
      return { ...spot, site };
  }
  throw new Error("no room beside a road");
}

function placement(id: string, modelId: string, spot: ReturnType<typeof besideRoad>, hut: boolean): VectorPlacement {
  const footprint = square(spot.center, 5),
    entrance: Point = [spot.center[0] - spot.normal[0] * 5.5, spot.center[1] - spot.normal[1] * 5.5],
    area = regionArea(footprint);
  return {
    id,
    modelId,
    position: spot.center,
    facingDegrees: 0,
    origin: "automatic",
    editPolicy: "editable",
    site: spot.site,
    accesses: [spot.anchor],
    building: {
      kind: hut ? "housing" : "facility",
      label: id,
      districtId: "compound-support",
      provenance: "provisional",
      dimensionSource: "test",
      footprint: [footprint],
      reserved: [spot.site],
      entrances: [
        {
          id: `${id}:door`,
          point: entrance,
          outward: [-spot.normal[0], -spot.normal[1]],
          widthMeters: 1.5,
          connector: [entrance, spot.at],
          accessIndex: 0
        }
      ],
      dwellings: hut ? 1 : 0,
      floorFootprintMeters2: area,
      storeys: hut ? 1 : 2,
      residentialShare: hut ? 1 : 0
    }
  };
}

/** A stand-in planner: barracks near the centre (and one far out with `far`), and two support huts. */
const testPlanner =
  (far = false, seen: VectorCityDocument[] = []): VectorCompoundPlanner =>
  (doc, context) => {
    seen.push(structuredClone(doc));
    const taken: VectorPolygon[] = [],
      add = (id: string, model: string, hut: boolean, near = true) => {
        const spot = besideRoad(doc, taken, near);
        taken.push(spot.site);
        doc.placements[id] = placement(id, model, spot, hut);
        return id;
      };
    const barracks = [add("compound:barracks:0", "compound-facility.barracks", false)];
    if (far) barracks.push(add("compound:barracks:1", "compound-facility.barracks", false, false));
    const huts = [
      add("compound:hut:0", "compound-hut.cottage", true),
      add("compound:hut:1", "compound-hut.cottage", true)
    ];
    let left = context.coreTargetPopulation;
    const entries = barracks.map(id => {
      const housed = Math.min(24, left);
      left -= housed;
      return { id, role: "camp", capacity: 24, housed };
    });
    return {
      placementIds: [...barracks, ...huts],
      pathIds: [],
      entries,
      districts: [{ id: "compound-support", use: "residential", inside: true, polygon: doc.site!.domain[0] }]
    };
  };

const skeleton = () => {
  const input = syntheticVectorInput("compound-g0", 120, false);
  input.context.targetPopulation = 300;
  return generateVectorSkeleton(input, {
    ...DEFAULT_VECTOR_GENERATION,
    seed: "compound-g0",
    settlementGroup: "monastery"
  }).document;
};
const settings = { ...DEFAULT_VECTOR_URBAN, mode: "medieval-facilities" as const, population: 300 };

describe("compound engine skeleton (docs/plan/ce-meshless-burg-group-generation.md G0)", () => {
  it("sizes the support huts by the group's monotone share", () => {
    expect([0, 56, 57, 112, 113, 225, 1000].map(n => compoundSupportDwellings("fort", n))).toEqual([
      0, 0, 1, 1, 2, 4, 4
    ]);
    expect(compoundSupportDwellings("monastery", 800)).toBe(8);
    expect(compoundSupportDwellings("caravanserai", 800)).toBe(4);
    expect(compoundSupportDwellings("trading_post", 800)).toBe(6);
    expect(compoundSupportPopulation(300, 5)).toBe(23);
    expect(compoundSupportPopulation(3, 4)).toBe(3);
  });

  it("records the core apart from the huts and passes the strict validation, generated again the same", () => {
    const seen: VectorCityDocument[] = [],
      source = skeleton(),
      doc = generateVectorCompound(source, settings, { planners: { monastery: testPlanner(false, seen) } }),
      u = doc.urban!,
      r = u.report;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(u.algorithm).toBe("vector-urban-compound-v1");
    expect(u.settings.settlementGroup).toBe("monastery");
    expect(u.settings.plotFabric).toBeUndefined();
    expect(doc.context.settlementGroup).toBe("monastery");
    // 300 people: 5 huts' worth (23 people) for the huts, 277 for the core, 24 of them in the barracks.
    expect(u.compound).toEqual({
      group: "monastery",
      housingTargetPopulation: 23,
      entries: [{ id: "compound:barracks:0", role: "camp", capacity: 24, housed: 24 }]
    });
    expect(r.requiredDwellings).toBe(5);
    expect(r.assignedDwellings).toBe(2);
    expect(r.coreHousedPopulation).toBe(24);
    expect(r.assignedPopulation + r.coreHousedPopulation! + r.unplacedPopulation).toBe(300);
    expect(r.unplacedPopulation).toBe(300 - 24 - r.assignedPopulation);
    expect(r.placedFacilities).toBe(1);
    expect(r.housingBuildings).toBe(2);
    expect(r.reasons).toContain("compound-capacity");
    expect(u.checkpoints.find(c => c.id === "housing")!.placementIds).toEqual(
      expect.arrayContaining(["compound:barracks:0", "compound:hut:0", "compound:hut:1"])
    );
    // The environment before the compound, without the open land split round it.
    const { landUse: _land, ...environment } = source.environment!;
    expect(u.baseEnvironment).toEqual(environment);

    // Generated again (`develop`) on its skeleton, restored with its environment: the same compound.
    const again = generateVectorCompound(doc, settings, { planners: { monastery: testPlanner(false, seen) } });
    expect(seen[1].environment).toEqual(seen[0].environment);
    expect(seen[1].placements).toEqual(seen[0].placements);
    expect(again.placements).toEqual(doc.placements);
    expect(again.urban!.compound).toEqual(u.compound);
    expect(validateVectorDocument(again)).toEqual([]);

    // The strict checks refuse a core that does not add up, or a structure that is not there.
    const wrong = structuredClone(doc);
    wrong.urban!.compound!.entries[0].housed = 23;
    expect(validateVectorDocument(wrong)).toContain("urban-compound");
    const missing = structuredClone(doc);
    missing.urban!.compound!.entries[0].id = "compound:nowhere";
    expect(validateVectorDocument(missing)).toContain("urban-compound");
    const tall = structuredClone(doc);
    tall.placements["compound:hut:0"].building!.storeys = 2;
    expect(validateVectorDocument(tall)).toContain("building:compound:hut:0");
  });

  it("breaks its people down by shelter for the status line", () => {
    const doc = generateVectorCompound(skeleton(), settings, { planners: { monastery: testPlanner() } });
    doc.urban!.compound!.entries[0].role = "monasteryCuria";
    expect(vectorCompoundBreakdown(doc)).toEqual({
      group: "monastery",
      total: 300,
      core: 0,
      annex: 24,
      support: doc.urban!.report.assignedPopulation,
      unplaced: doc.urban!.report.unplacedPopulation,
      outsideMap: 0
    });
    expect(vectorCompoundBreakdown(skeleton())).toBeUndefined();
  });

  it("houses nobody in the huts of a compound too small for one, every person counted", () => {
    const doc = generateVectorCompound(
      skeleton(),
      { ...settings, population: 40 },
      {
        planners: {
          monastery: (d, context) => {
            expect(context.supportDwellings).toBe(0);
            return testPlanner()(d, context);
          }
        }
      }
    );
    const r = doc.urban!.report;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.compound!.housingTargetPopulation).toBe(0);
    expect(r.assignedPopulation).toBe(0);
    expect(r.coreHousedPopulation).toBe(24);
    expect(r.unplacedPopulation).toBe(16);
  });

  it("counts a core structure cut off by the map as housed beyond it", () => {
    const source = skeleton();
    const doc = generateVectorCompound(source, settings, { planners: { monastery: testPlanner(true) } });
    const far = doc.placements["compound:barracks:1"],
      reach = Math.max(...far.site.outer.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))),
      near = Math.max(
        ...doc.placements["compound:barracks:0"].site.outer.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))
      );
    expect(reach).toBeGreaterThan(near + 20);
    // The same compound on a map that ends between its two barracks.
    const cropped = structuredClone(source);
    cropped.frame.mapExtentMeters = 2 * Math.ceil((near + reach) / 2);
    const cut = generateVectorCompound(cropped, settings, { planners: { monastery: testPlanner(true) } }),
      r = cut.urban!.report;
    expect(validateVectorDocument(cut)).toEqual([]);
    expect(cut.placements["compound:barracks:1"]).toBeUndefined();
    expect(cut.urban!.compound!.entries.map(e => e.id)).toEqual(["compound:barracks:0"]);
    expect(r.coreHousedPopulation).toBe(24);
    expect(r.outsideMapPopulation).toBeGreaterThanOrEqual(24);
    expect(r.assignedPopulation + r.coreHousedPopulation! + r.unplacedPopulation + (r.outsideMapPopulation ?? 0)).toBe(
      300
    );
  });

  it("shares its recipe on the environment before it", () => {
    const doc = generateVectorCompound(skeleton(), settings, { planners: { monastery: testPlanner() } }),
      recipe = vectorRecipe(doc);
    expect(recipe.input.environment).toEqual(doc.urban!.baseEnvironment);
    expect(recipe.input.placements["compound:hut:0"]).toBeUndefined();
    expect(recipe.skeleton.settlementGroup).toBe("monastery");
    expect(recipe.urban!.settlementGroup).toBe("monastery");
  });

  it("is the engine the dispatcher sends an enabled group to, on the city and on its develop", () => {
    const source = skeleton(),
      task = { kind: "urban" as const, settings };
    expect(vectorGenerationEngine(source, task)).toBe("compound");
    // No caravanserai planner is registered yet (G4): reaching the compound engine is what refuses.
    expect(() =>
      dispatchVectorGeneration(source, { kind: "urban", settings: { ...settings, settlementGroup: "caravanserai" } })
    ).toThrow("compound-planner-missing");
    const doc = generateVectorCompound(source, settings, { planners: { monastery: testPlanner() } });
    expect(vectorGenerationEngine(doc, task)).toBe("compound");
    expect(vectorGenerationEngine(source, { kind: "urban", settings: { ...settings, settlementGroup: "town" } })).toBe(
      "urban"
    );
  });

  it("refuses a group without a planner or outside the compound groups", () => {
    expect(() => generateVectorCompound(skeleton(), { ...settings, settlementGroup: "caravanserai" })).toThrow(
      "compound-planner-missing"
    );
    expect(() => generateVectorCompound(skeleton(), { ...settings, settlementGroup: "town" })).toThrow(
      "compound-group"
    );
  });
});
