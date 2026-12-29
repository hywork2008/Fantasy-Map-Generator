import { describe, expect, it } from "vitest";
import goth from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { cellHouseCount, cellHouseRing, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { vectorInputFromEditor } from "./editorInput";
import { vectorCountryside } from "./forest";
import { vectorInputFromDescriptor } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { curvedRibbon, raiseVectorRibbonLand, vectorApproachBands, vectorGrowthBands } from "./suburbs";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

describe("roadside ribbon beyond the wall (feature parity P7a)", () => {
  it("keeps only modest houses along the approaches, past the glacis and within the band", () => {
    const d = structuredClone(goth.descriptor) as unknown as BurgSiteDescriptor;
    d.burg.shanty = false;
    const skeleton = generateVectorSkeleton(vectorInputFromDescriptor(d), {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "p",
        wall: "ellipse"
      }).document,
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: d.burg.population }),
      { bands } = vectorApproachBands(city),
      wall = samplePath(city.paths["auto-wall"]).map(s => s.point);
    expect(bands.length).toBeGreaterThan(0);
    let outside = 0;
    for (const cell of Object.values(city.fabric!.cells)) {
      if (cell.inside) continue;
      for (let i = 0; i < cellHouseCount(cell); i++) {
        const ring = cellHouseRing(cell, i),
          c = polygonCentroid(ring),
          near = bands
            .map(b => ({
              b,
              d: nearestOnPolyline(c, b.points).dist,
              g: Math.hypot(c[0] - b.points[0][0], c[1] - b.points[0][1])
            }))
            .sort((x, y) => x.d - y.d)[0];
        outside++;
        expect(near.d).toBeLessThanOrEqual(20);
        expect(near.g).toBeGreaterThanOrEqual(near.b.clearance);
        expect(near.g).toBeLessThanOrEqual(near.b.clearance + near.b.length);
        expect(nearestOnPolyline(c, wall).dist).toBeGreaterThanOrEqual(near.b.clearance);
        expect(Math.abs(polygonArea(ring))).toBeLessThanOrEqual(220);
      }
    }
    expect(outside).toBeGreaterThan(0);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });
});

describe("the town beyond its wall grows along the gate roads (gate-ribbon plan W1, W2)", () => {
  const town = (seed: string, sized: number, actual: number) => {
    const settings = {
      ...defaultGenerationSettings(),
      population: defaultPopulationSettings(sized),
      wallShape: "square" as const
    };
    settings.config = {
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, walls: true, shanty: false, port: false }
    };
    const input = vectorInputFromEditor({
      settings,
      seed,
      frame: { extentMeters: 1600, cityRadiusMeters: 396, blockSizeMeters: 50 },
      lotOccupancy: 1
    });
    input.context.targetPopulation = actual;
    const wall = vectorWallChoice(settings, seed, input.context.historicalPeriod ?? "ageOfExploration");
    const skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document;
    return generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: actual, lotOccupancy: 1 });
  };
  // Every street block beyond the wall lies on a strip along an approach, past its glacis. An approach whose own road
  // ends short of its ribbon runs on along the road it joins (`raiseVectorRibbonLand`).
  const onApproaches = (city: ReturnType<typeof town>) => {
    const bands = [
        ...vectorApproachBands(city).bands,
        ...vectorApproachBands(city, { openWall: true, chain: true }).bands
      ],
      ring = samplePath(city.paths["auto-wall"]).map(s => s.point);
    for (const cell of Object.values(city.fabric!.cells)) {
      const c = polygonCentroid(unpackPoints(cell.ring, cell.origin));
      if (pointInPolygon(c, ring)) continue;
      expect(bands.some(b => nearestOnPolyline(c, b.points).dist < 2 * 56)).toBe(true);
      expect(Math.min(...ring.map((p, i) => pointSegmentDistance(c, p, ring[(i + 1) % ring.length])))).toBeGreaterThan(
        20
      );
    }
  };

  it("leaves no ring of blocks between the round site and a square wall", () => {
    const city = town("w1-square", 5000, 5000);
    onApproaches(city);
    expect(city.urban!.report.unplacedDwellings).toBe(0);
  });

  it("leaves no ring of blocks round an open sea wall whose land reaches round its ends", () => {
    const settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = {
      ...settings.config,
      coast: "straight",
      rivers: ["toCoast"],
      features: { ...settings.config.features, walls: true, port: true }
    };
    settings.facilityLayout = "population";
    const input = vectorInputFromEditor({
        settings,
        seed: "a1",
        frame: { extentMeters: 1068, cityRadiusMeters: 250, blockSizeMeters: 50 },
        lotOccupancy: 0.8
      }),
      wall = vectorWallChoice(settings, "a1", input.context.historicalPeriod ?? "ageOfExploration", 1068),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "a1", ...wall }).document,
      city = generateVectorUrban(skeleton, {
        ...DEFAULT_VECTOR_URBAN,
        mode: "medieval-facilities",
        population: 5000,
        lotOccupancy: 0.8
      });
    expect(wall.wallCoast).toBe("open");
    onApproaches(city);
    expect(city.urban!.report.unplacedDwellings).toBe(0);
  });

  it("houses what the interior cannot hold along the approaches, not round the wall", () => {
    const city = town("w2-square", 5000, 7000);
    onApproaches(city);
    expect(city.urban!.report.capacityOutside).toBeGreaterThan(0);
    expect(city.urban!.report.unplacedDwellings).toBe(0);
  });
});

describe("roadside strip along a bending road (pre-acceptance U4)", () => {
  it("bends with the road instead of boxing the bend", () => {
    // 150 m east, then a 60° turn and 150 m on, every 2 m as the approach bands sample it.
    const road: [number, number][] = [];
    for (let s = 0; s <= 150; s += 2) road.push([s, 0]);
    for (let s = 2; s <= 150; s += 2) road.push([150 + s * Math.cos(Math.PI / 3), s * Math.sin(Math.PI / 3)]);
    const strip = curvedRibbon(road, () => 28);
    expect(strip).toHaveLength(1);
    const outline = strip![0];
    // The road lies inside the strip, and no part of the strip stands farther from the road than its half width
    // (a box over the bend would leave its corner about 40 m out).
    for (const q of road.slice(1, -1)) expect(pointInPolygon(q, outline)).toBe(true);
    for (const q of outline) expect(nearestOnPolyline(q, road).dist).toBeLessThan(28 + 3);
  });
});

describe("an FMG burg's growth along its approaches (urban morphology, feature parity P9b)", () => {
  // Gothengsfeld's two approaches lead to a village (1,292 people) and a city (12,204); the measured traffic is set the
  // other way round, so the two growth sources pick different approaches.
  const town = (source: "neighbors" | "traffic") => {
    const d = structuredClone(goth.descriptor) as unknown as BurgSiteDescriptor;
    d.urbanMorphology = { seed: "p9b", wallPhases: [], anchors: [] } as unknown as NonNullable<
      BurgSiteDescriptor["urbanMorphology"]
    >;
    d.roads[0].approachTraffic = { cargoSlots: 0, through: 0, share: 0.8 };
    d.roads[1].approachTraffic = { cargoSlots: 0, through: 0, share: 0.2 };
    const input = vectorInputFromDescriptor(d);
    input.context.requestedSettings = { config: defaultGenerationSettings().config, approachGrowthSource: source };
    return generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "p", wall: "ellipse" }).document;
  };
  const grown = (doc: ReturnType<typeof town>) =>
    Object.fromEntries(
      vectorGrowthBands(doc, vectorApproachBands(doc).bands)!.map(b => [b.groupId.split(":").slice(0, 3).join(":"), b])
    );

  it("grows the approach to the larger neighbour, or with traffic the busier one, out to the mesh editor's lengths", () => {
    const byNeighbours = grown(town("neighbors")),
      byTraffic = grown(town("traffic"));
    // To the city: a major approach (weight 1) grows 500 m; to the village a minor one (0.5) 115 m.
    expect(byNeighbours["fmg-road:10:1"].length).toBeCloseTo(500);
    expect(byNeighbours["fmg-branch:10:0"].length).toBeCloseTo(115);
    // By traffic the village road carries 80%: it grows 500 m, the city road (a quarter of that share) 369 m.
    expect(byTraffic["fmg-branch:10:0"].length).toBeCloseTo(500);
    expect(byTraffic["fmg-road:10:1"].length).toBeCloseTo(368.75);
  });

  it("lays the roadside land out along the grown approach", () => {
    const doc = town("neighbors"),
      road = grown(doc)["fmg-road:10:1"],
      reach = (d: ReturnType<typeof town>) =>
        Math.max(
          ...d
            .site!.domain.flatMap(r => r.outer)
            .map(q => {
              const hit = nearestOnPolyline(q, road.points);
              return hit.dist < 40 ? Math.hypot(q[0] - road.points[0][0], q[1] - road.points[0][1]) : 0;
            })
        );
    // The strip holds the dwellings the town builds beyond its wall, not the growth plan's whole reach
    // (docs/analytics/ce-meshless-fmg-20261205.md): none, and it is the faubourg before the gate; many, and it runs
    // past the land-use band's 90 m (rural: 30 m glacis and 60 m of ribbon) towards the grown approach's 530 m.
    expect(reach(raiseVectorRibbonLand(doc, false).document)).toBeLessThan(150);
    expect(reach(raiseVectorRibbonLand(doc, false, 600).document)).toBeGreaterThan(300);
  });
});

describe("an open town's roadside beyond its own land (feature parity P9e)", () => {
  it("keeps the town's land as its edge and lines only its approaches beyond it", () => {
    const settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(4000) };
    // The shanty beyond an open town stands on land of its own (P9e-4); here only the roadside is looked at.
    settings.config = {
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, walls: false, shanty: false }
    };
    const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed: "p9e", frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, "p9e", input.context.historicalPeriod ?? "ageOfExploration"),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "p9e", ...wall }).document,
      edge = skeleton.site!.edge!;
    expect(wall.wall).toBe("none");
    expect(edge).toBeDefined();
    const area = (regions: typeof edge) => regions.reduce((n, r) => n + Math.abs(polygonArea(r.outer)), 0);
    expect(area(skeleton.site!.domain)).toBeGreaterThan(area(edge));
    const city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 4000, lotOccupancy: 1 }),
      { bands, open } = vectorApproachBands(city);
    expect(open).toBe(true);
    let outside = 0;
    for (const cell of Object.values(city.fabric!.cells)) {
      for (let i = 0; i < cellHouseCount(cell); i++) {
        const ring = cellHouseRing(cell, i);
        // Past the lots of the town's edge, whose blocks reach a little beyond it.
        const c = polygonCentroid(ring);
        if (edge.some(r => pointInPolygon(c, r.outer) || nearestOnPolyline(c, [...r.outer, r.outer[0]]).dist < 15))
          continue;
        outside++;
        // A house beyond the town's land is a roadside house: it fronts an approach (its lot within 20 m of the road),
        // a modest one.
        expect(Math.min(...bands.map(b => nearestOnPolyline(c, b.points).dist))).toBeLessThanOrEqual(22);
        expect(Math.abs(polygonArea(ring))).toBeLessThanOrEqual(220);
      }
    }
    expect(outside).toBeGreaterThan(0);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });

  it("takes an FMG city's walls, port and shanty from its burg, not the editor's site settings", () => {
    const d = structuredClone(goth.descriptor) as unknown as BurgSiteDescriptor;
    d.burg.walls = false;
    const settings = { ...defaultGenerationSettings(), descriptor: d };
    expect(settings.config.features.walls).toBe(true);
    expect(vectorWallChoice(settings, "p", "ageOfExploration").wall).toBe("none");
  });
});

describe("an open town's wards and shanty (feature parity P9e-4)", () => {
  it("lays the ward mix over the town's whole land and the shanty beyond it", () => {
    const settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(4000) };
    settings.config = {
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, walls: false, shanty: true }
    };
    const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed: "s5", frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, "s5", input.context.historicalPeriod ?? "ageOfExploration"),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "s5", ...wall }).document,
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 4000, lotOccupancy: 1 }),
      centre = city.site!.center,
      reach = Math.max(
        ...city.site!.edge!.flatMap(r => r.outer).map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1]))
      ),
      blocks = [...new Map(city.urban!.districts.map(d => [d.id.replace(/:parcel:\d+$/, ""), d])).values()],
      out = (d: (typeof blocks)[number]) => {
        const c = polygonCentroid(d.polygon.outer);
        return Math.hypot(c[0] - centre[0], c[1] - centre[1]) / reach;
      };
    const shanty = blocks.filter(d => d.ward === "shanty");
    expect(shanty.length).toBeGreaterThanOrEqual(3);
    expect(shanty.length).toBeLessThanOrEqual(6);
    for (const d of shanty) expect(d.inside).toBe(false);
    // Wards reach the town's edge: past the 65% of its radius that once bounded an open town's wards.
    expect(blocks.some(d => d.inside && d.ward && d.ward !== "shanty" && out(d) > 0.65)).toBe(true);
    for (const d of blocks.filter(b => b.inside)) expect(d.ward).toBeDefined();
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });

  it("keeps walled shanty strips separated from gate openings so they never fuse into intramural blocks", () => {
    const settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = {
      ...settings.config,
      coast: "none",
      rivers: ["through"],
      relief: false,
      features: { ...settings.config.features, walls: true, plaza: true, temple: true, citadel: true, shanty: true },
      layout: "organic"
    };
    const frame = { extentMeters: 1120, cityRadiusMeters: 220, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed: "9rkw8y", frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, "9rkw8y", input.context.historicalPeriod ?? "lateMedieval"),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "9rkw8y", ...wall }).document,
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
    const wallPath = Object.values(city.paths).find(p => p.role === "wall" && !p.id.includes("inner"));
    expect(wallPath).toBeDefined();
    // The intramural site domain piece (containing the town centre) must not absorb an extramural shanty strip
    // protruding far outside the wall through a gate opening.
    const innerPiece = city.site!.domain.find(p => pointInPolygon(city.site!.center, p.outer));
    expect(innerPiece).toBeDefined();
    const wallRing = samplePath(wallPath!).map(s => s.point);
    const closedWall = [...wallRing, wallRing[0]];
    const passageGates = Object.values(city.connections.gates)
      .filter(g => g.kind === "passage" && g.wallPathId === wallPath!.id)
      .map(g => city.connections.nodes[g.nodeId]!.position);
    // Vertices of the intramural site domain near any passage gate must stay within its gate opening (~9 m),
    // never absorbing an extramural shanty wing stretching 40+ m along the wall.
    const nearPassageOutside = innerPiece!.outer
      .filter(q => !pointInPolygon(q, wallRing) && passageGates.some(gp => Math.hypot(q[0] - gp[0], q[1] - gp[1]) < 60))
      .map(q => nearestOnPolyline(q, closedWall).dist);
    expect(Math.max(0, ...nearPassageOutside)).toBeLessThan(12);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });

  it("keeps extramural ribbon strips off natural river floodplains and leaves artificial moats out of meadows", () => {
    const settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(4000) };
    settings.config = {
      ...settings.config,
      coast: "none",
      rivers: ["beside"],
      features: { ...settings.config.features, walls: true, citadel: true, plaza: true, temple: true }
    };
    const frame = { extentMeters: 1200, cityRadiusMeters: 250, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed: "ribbon-river", frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, "ribbon-river", input.context.historicalPeriod ?? "lateMedieval"),
      skeleton = generateVectorSkeleton(input, {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "ribbon-river",
        ...wall
      }).document,
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 4000, lotOccupancy: 1 }),
      river = Object.values(city.paths).find(p => p.role === "river" && !p.id.includes("moat"))!;
    expect(river).toBeDefined();
    const riverLine = samplePath(river).map(s => s.point);
    const halfW = river.width.leftMeters;
    const outsideDistricts = city.urban!.districts.filter(d => !d.inside);
    // Extramural suburb blocks must stay well clear of the river channel (floodplain buffer).
    for (const d of outsideDistricts) {
      const c = polygonCentroid(d.polygon.outer);
      expect(nearestOnPolyline(c, riverLine).dist).toBeGreaterThanOrEqual(halfW + 10);
    }
  });

  it("shrinks glacis clearance for early medieval towns and varies deterministically by seed", () => {
    const buildPeriod = (period: "earlyMedieval" | "lateMedieval", seed: string) => {
      const settings = {
        ...defaultGenerationSettings(),
        historicalPeriod: period,
        population: defaultPopulationSettings(3000),
        wallShape: "round" as const
      };
      settings.config = {
        ...settings.config,
        coast: "none",
        rivers: [],
        relief: false,
        features: { ...settings.config.features, walls: true, shanty: false, port: false }
      };
      const frame = { extentMeters: 1200, cityRadiusMeters: 220, blockSizeMeters: 50 },
        input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }),
        wall = vectorWallChoice(settings, seed, period),
        skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document,
        city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 3000, lotOccupancy: 1 }),
        wallRing = samplePath(city.paths["auto-wall"]).map(s => s.point),
        closedWall = [...wallRing, wallRing[0]],
        { bands } = vectorApproachBands(city),
        countryside = vectorCountryside(city, city.urban!.domain),
        countrysideMinGap = Math.min(
          ...countryside.flatMap(r =>
            r.outer.filter(p => !pointInPolygon(p, wallRing)).map(p => nearestOnPolyline(p, closedWall).dist)
          )
        );
      return { clearances: bands.map(b => b.clearance), countrysideMinGap };
    };

    const earlyA = buildPeriod("earlyMedieval", "glacis-seed-a");
    const earlyA2 = buildPeriod("earlyMedieval", "glacis-seed-a");
    const earlyB = buildPeriod("earlyMedieval", "glacis-seed-b");
    const lateA = buildPeriod("lateMedieval", "glacis-seed-a");

    expect(earlyA.clearances).toEqual(earlyA2.clearances);
    expect(Math.max(...earlyA.clearances)).toBeLessThan(Math.min(...lateA.clearances));
    expect(earlyA.clearances.every(c => c >= 8 && c <= 16)).toBe(true);
    expect(lateA.clearances.every(c => c >= 20 && c <= 36)).toBe(true);
    expect(earlyA.countrysideMinGap).toBeLessThan(lateA.countrysideMinGap);
    expect(earlyA.clearances).not.toEqual(earlyB.clearances);
  });
});
