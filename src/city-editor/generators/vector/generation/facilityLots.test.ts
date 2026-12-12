import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings, planPopulation } from "@/city-editor/generators/populationPlan";
import { synthSite } from "@/city-editor/generators/site/synthSite";
import { cellHouseRing, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import { vectorInputFromEditor } from "./editorInput";
import { vectorInputFromDescriptor } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { bridgeSyntheticCrossings } from "./syntheticCrossings";
import { tanneryWaterWorks } from "./tanneryWaterWorks";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { waterDistance } from "./urbanPacking";
import { vectorWallChoice } from "./wallShape";

describe("population facilities on the CE street blocks (facility mode)", () => {
  it("houses everyone round the facilities, each on whole lots of one street block", () => {
    const seed = "facility-lots",
      settings = {
        ...defaultGenerationSettings(),
        facilityLayout: "population" as const,
        wallShape: "polygon" as const
      };
    settings.config = {
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, walls: true, port: false, shanty: false }
    };
    settings.population = defaultPopulationSettings(2000);
    const input = vectorInputFromEditor({
        settings,
        seed,
        frame: { extentMeters: 600, cityRadiusMeters: 200, blockSizeMeters: 50 },
        lotOccupancy: 1
      }),
      wall = vectorWallChoice(settings, seed, input.context.historicalPeriod ?? "ageOfExploration"),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, mode: "medieval-facilities", population: 2000 }),
      report = city.urban!.report;
    expect(report.unplacedDwellings).toBe(0);
    expect(report.placedFacilities / report.requiredFacilities).toBeGreaterThan(0.85);
    const cells = Object.values(city.fabric!.cells);
    // A house beside a facility stands on a rectangle, not on an L or a wedge the facility left of its lot (U3).
    // Only CE's own corner lots beside it keep other shapes; before, nine in ten houses beside one were cut shapes.
    const sites = city
      .urban!.ownedPlacements.map(id => city.placements[id])
      .filter(p => p.building?.kind === "facility")
      .map(p => p.site.outer);
    let beside = 0,
      shaped = 0;
    for (const k of cells)
      for (let i = 0; i < k.houses.offsets.length; i++) {
        const ring = cellHouseRing(k, i);
        if (!sites.some(site => site.some(q => ring.some(r => Math.hypot(q[0] - r[0], q[1] - r[1]) < 0.5)))) continue;
        beside++;
        if (ring.length !== 4) shaped++;
      }
    expect(beside).toBeGreaterThan(0);
    expect(shaped / beside).toBeLessThan(0.15);
    let siteArea = 0,
      footprintArea = 0;
    for (const id of city.urban!.ownedPlacements) {
      const p = city.placements[id];
      // The kiln works out on the roads stand on ground of their own, laid before the street plan (§8.15).
      if (p.building?.kind !== "facility" || p.building.districtId === "edge-works") continue;
      // The facility takes its own outline and only the pieces of lots no house takes, no yard of whole lots (U3).
      siteArea += regionArea(p.site);
      footprintArea += p.building.footprint.reduce((n, f) => n + regionArea(f), 0);
      // Within one street block, and no house on its parcel.
      const c = polygonCentroid(p.site.outer),
        cell = cells.find(k => pointInPolygon(c, unpackPoints(k.ring, k.origin)))!;
      expect(cell).toBeDefined();
      expect(
        regionBoolean([p.site], [{ outer: unpackPoints(cell.ring, cell.origin), holes: [] }], "difference").reduce(
          (n, r) => n + regionArea(r),
          0
        )
      ).toBeLessThan(0.5);
      for (const k of cells)
        for (let i = 0; i < k.houses.offsets.length; i++)
          expect(
            regionBoolean([p.site], [{ outer: cellHouseRing(k, i), holes: [] }], "intersection").reduce(
              (n, r) => n + regionArea(r),
              0
            )
          ).toBeLessThan(1e-4);
    }
    // Whole lots made the yards 0.6–0.7 of the buildings.
    expect((siteArea - footprintArea) / footprintArea).toBeLessThan(0.35);
  }, 300000);
});

describe("the tanners' row on the bank below the town (tanners' row plan T2)", () => {
  it("lines the bank beyond the wall with yards backing onto the water, intakes upstream, served by a lane", () => {
    const seed = "fixture",
      settings = {
        ...defaultGenerationSettings(),
        facilityLayout: "population" as const,
        wallShape: "polygon" as const
      };
    settings.config = {
      ...settings.config,
      rivers: ["through"],
      features: { ...settings.config.features, walls: true, port: false, shanty: false }
    };
    settings.population = defaultPopulationSettings(5000);
    const frame = { extentMeters: 1584, cityRadiusMeters: 396, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 });
    input.context.targetPopulation = 5000;
    const wall = vectorWallChoice(settings, seed, input.context.historicalPeriod ?? "ageOfExploration", 1584),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
      city = generateVectorUrban(skeleton, {
        ...DEFAULT_VECTOR_URBAN,
        mode: "medieval-facilities",
        population: 5000,
        lotOccupancy: 1
      });
    const yards = Object.values(city.placements).filter(p => p.modelId === "trade-workshop.dedicated-wet-tannery");
    expect(yards.length).toBeGreaterThanOrEqual(10);
    const river = samplePath(Object.values(city.paths).find(p => p.role === "river")!).map(s => s.point),
      along = (p: Point) => {
        const h = nearestOnPolyline(p, river);
        let s = 0;
        for (let i = 0; i < h.segIndex; i++)
          s += Math.hypot(river[i + 1][0] - river[i][0], river[i + 1][1] - river[i][1]);
        return (
          s +
          h.t *
            Math.hypot(river[h.segIndex + 1][0] - river[h.segIndex][0], river[h.segIndex + 1][1] - river[h.segIndex][1])
        );
      };
    for (const p of yards) {
      // The model's ports in its plan frame (x, -z), turned and mirrored as the placement draws it.
      const a = (p.facingDegrees * Math.PI) / 180,
        port = (x: number): Point => {
          const lx = (p.mirrored ? -1 : 1) * x;
          return [
            p.position[0] + lx * Math.cos(a) - 8 * Math.sin(a),
            p.position[1] + lx * Math.sin(a) + 8 * Math.cos(a)
          ];
        };
      const intake = port(-7.5),
        effluent = port(7.5);
      expect(waterDistance(city, [{ outer: [intake, effluent, intake], holes: [] }])).toBeLessThan(2.5);
      expect(along(effluent)).toBeGreaterThan(along(intake));
      const e = p.building!.entrances[0];
      expect(e.accessIndex !== undefined || e.fabricLine !== undefined).toBe(true);
      // Both channels run square from the back out into the water, no farther than the revetment allows.
      const works = tanneryWaterWorks(city, p)!;
      expect(works.channels).toHaveLength(2);
      for (const ch of works.channels) {
        const [a0, a1, b1] = ch.outer;
        expect(Math.hypot(b1[0] - a1[0], b1[1] - a1[1])).toBeLessThan(3);
        expect(Math.hypot(a1[0] - a0[0], a1[1] - a0[1])).toBeCloseTo(0.6, 6);
      }
    }
    // Tanners' lanes keep clear of projecting wall and gate towers outside the town wall.
    const walls = Object.values(city.paths)
      .filter(p => p.role === "wall")
      .map(p => samplePath(p).map(s => s.point));
    for (const lane of Object.values(city.paths).filter(p => p.id.startsWith("urban-tanners-lane:"))) {
      for (const pt of samplePath(lane).map(s => s.point)) {
        for (const wallLine of walls) {
          expect(nearestOnPolyline(pt, wallLine).dist).toBeGreaterThanOrEqual(7);
        }
      }
    }
  }, 300000);
});

describe("a tanners' leat where the bank bends too much for a row (tanners' row plan T3)", () => {
  it("digs a straight leat off the meandering river and lines its land side with yards", () => {
    const seed = "fixture",
      settings = { ...defaultGenerationSettings(), facilityLayout: "population" as const };
    settings.config = {
      ...settings.config,
      rivers: ["meander"],
      features: { ...settings.config.features, walls: false, port: false, shanty: false }
    };
    settings.population = defaultPopulationSettings(5000);
    // The meshless editor now smooths a synthesized meander (curvedRivers.ts) and no FMG fixture bends sharply enough
    // for a leat, so the site is assembled as the editor did before: the synthesized corridor's sharp polyline bends,
    // bridged by the synthesized-site planner, on the flat datum.
    const period = "ageOfExploration",
      site = synthSite("largeTown", settings.config, seed, planPopulation(settings.population, period, 1584));
    site.historicalPeriod = period;
    site.terrain.heightfield!.elevationsMeters = site.terrain.heightfield!.elevationsMeters.map(
      () => site.terrain.elevationMeters
    );
    const input = bridgeSyntheticCrossings(vectorInputFromDescriptor(site));
    input.recipe.seed = seed;
    input.context.historicalPeriod = period;
    input.context.targetPopulation = 5000;
    const wall = vectorWallChoice(settings, seed, period, 1584),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
      city = generateVectorUrban(skeleton, {
        ...DEFAULT_VECTOR_URBAN,
        mode: "medieval-facilities",
        population: 5000,
        lotOccupancy: 1
      });
    const leat = Object.values(city.paths).find(p => p.id.startsWith("urban-tanners-leat:"));
    expect(leat?.role).toBe("river");
    expect(city.urban!.ownedPaths).toContain(leat!.id);
    const line = samplePath(leat!).map(s => s.point),
      onLeat = Object.values(city.placements).filter(
        p =>
          p.modelId === "trade-workshop.dedicated-wet-tannery" &&
          tanneryWaterWorks(city, p)!.channels.every(c => nearestOnPolyline(c.outer[2], line).dist < 2)
      );
    expect(onLeat.length).toBeGreaterThanOrEqual(3);
  }, 300000);

  it("with leat bends, digs a leat where a smooth meander breaks the row into reaches", () => {
    // The T4/T5 measurement's synthetic-open-5000-meander town.
    const seed = "synthetic-open-5000-meander",
      settings = { ...defaultGenerationSettings(), facilityLayout: "population" as const };
    settings.config = {
      ...settings.config,
      rivers: ["meander"],
      features: { ...settings.config.features, walls: false, port: false, shanty: false }
    };
    settings.population = defaultPopulationSettings(5000);
    const frame = { extentMeters: 1584, cityRadiusMeters: 396, blockSizeMeters: 50 },
      // Generated on its own map, where the measured meander lies (a wider generation range lays another course).
      input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1, frameLimit: 1 });
    input.context.targetPopulation = 5000;
    const wall = vectorWallChoice(settings, seed, input.context.historicalPeriod ?? "ageOfExploration", 1584),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
      urban = { ...DEFAULT_VECTOR_URBAN, mode: "medieval-facilities" as const, population: 5000, lotOccupancy: 1 },
      leats = (doc: ReturnType<typeof generateVectorUrban>) =>
        Object.keys(doc.paths).filter(id => id.startsWith("urban-tanners-leat:")).length;
    // The default keeps one continuous row on the bank; `leat` takes the bends as a reason to dig.
    expect(leats(generateVectorUrban(skeleton, urban))).toBe(0);
    expect(leats(generateVectorUrban(skeleton, { ...urban, tanneryBends: "leat" }))).toBeGreaterThan(0);
  }, 300000);
});
