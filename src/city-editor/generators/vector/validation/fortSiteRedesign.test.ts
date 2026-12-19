import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { forestReservations } from "@/city-editor/generators/vector/forest";
import {
  CASTLE_FEATURE_ID,
  castleOutpostSearchInput,
  restyleVectorCastle
} from "@/city-editor/generators/vector/generation/castle";
import {
  castleOutpostFloorHolds,
  castleOutpostReserve,
  castleOutpostsFromEarthworks
} from "@/city-editor/generators/vector/generation/castleOutposts";
import {
  castleOutpostWarnings,
  vectorCastleOutposts
} from "@/city-editor/generators/vector/generation/castleOutpostWorks";
import { castleTiersFromEarthworks } from "@/city-editor/generators/vector/generation/castleTiers";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { earthworkHeight } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import { scarpBrows } from "@/city-editor/generators/vector/terrain/scarp";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortReliefSetting, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { evaluateFortSiteRedesignMetrics } from "./fortTerrainMetrics";

const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

function generateStandaloneFort(options: {
  seed: string;
  fortTerrain: FortTerrainSetting;
  fortRelief: FortReliefSetting;
  population: number;
  elevationRelief?: number;
  route?: "plain" | "river" | "through" | "coast";
}): VectorCityDocument {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(options.population),
    historicalPeriod: "highMedieval",
    fortTerrain: options.fortTerrain,
    fortRelief: options.fortRelief,
    elevationRelief: options.elevationRelief ?? 1,
    forestSettings: { version: 1, mode: "surroundings", density: "standard" }
  };
  const waterPatch =
    options.route === "river"
      ? { rivers: ["meander"] }
      : options.route === "through"
        ? { rivers: ["through"] }
        : options.route === "coast"
          ? { coast: "bay", rivers: [] }
          : { rivers: [] };
  settings.config = withPortTargets({
    ...settings.config,
    ...(waterPatch as Partial<GenerationSettings["config"]>),
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed: options.seed, settings, frame: FRAME, lotOccupancy: 1, frameScale: 1 };
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed: options.seed,
      targetPopulation: options.population,
      mode: "medieval-facilities",
      frameScale: 1
    },
    () => {
      throw new Error("editor input expected");
    }
  );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

/** Verify every road connects to `feature:castle:approach` (no dangling stubs) and imported roads reach the map edge. */
function assertRoadsConnectedAndReachEdge(doc: VectorCityDocument): void {
  const approachId = `${CASTLE_FEATURE_ID}:approach`;
  const roadIds = new Set(
    Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => p.id)
  );
  const adj = new Map<string, Set<string>>();
  for (const id of roadIds) adj.set(id, new Set());
  for (const node of Object.values(doc.connections.nodes)) {
    const incident = node.anchors.map(a => a.pathId).filter(id => roadIds.has(id));
    for (const a of incident) for (const b of incident) if (a !== b) adj.get(a)!.add(b);
  }
  const visited = new Set<string>([approachId]);
  const queue = [approachId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nxt of adj.get(cur) ?? []) {
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push(nxt);
      }
    }
  }
  const disconnected = [...roadIds].filter(id => !visited.has(id));
  expect(disconnected).toEqual([]);

  const mapHalf = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2;
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "road" || path.origin !== "imported") continue;
    const pts = samplePath(path).map(s => s.point);
    const maxEdge = Math.max(
      Math.max(Math.abs(pts[0][0]), Math.abs(pts[0][1])),
      Math.max(Math.abs(pts[pts.length - 1][0]), Math.abs(pts[pts.length - 1][1]))
    );
    expect(maxEdge, `${path.id} ${JSON.stringify(pts[0])} -> ${JSON.stringify(pts.at(-1))}`).toBeGreaterThanOrEqual(
      mapHalf - 40
    );
  }
}

describe("fort site & terrain redesign (docs/plan/ce-meshless-fort-site-and-terrain-redesign.md)", () => {
  it("reproduces the 7o2luz spur-fort case and measures all five redesign metrics", () => {
    const doc = generateStandaloneFort({
      seed: "7o2luz",
      fortTerrain: "spur-fort",
      fortRelief: "upland",
      population: 5000
    });
    const metrics = evaluateFortSiteRedesignMetrics(doc);
    const rock = strongholdRock(doc);
    const castle = doc.environment?.features[CASTLE_FEATURE_ID];
    const relief = doc.environment?.relief;
    if (process.env.CE_REDESIGN_LOG) {
      console.log("R0/R1 7o2luz metrics:", JSON.stringify(metrics));
    }
    expect(castle).toBeDefined();
    expect(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).toBeDefined();
    expect(rock).toBeDefined();
    expect(rock?.access ?? []).toEqual([]);
    expect(rock?.accessBearing).toBeTypeOf("number");
    // R1: confirmed approach gets a road-grade earthwork, leaving zero orphan access cuts and never carving a deep trench.
    const roadGrade = relief?.earthworks.find(
      w => w.kind === "road-grade" && w.id === `${CASTLE_FEATURE_ID}:approach-grade`
    );
    expect(roadGrade).toBeDefined();
    if (roadGrade?.kind === "road-grade") {
      // Even over a steep knoll or side slope, `road-grade` stays within ±1.5 m of local ground (no sunken canyon cuts).
      const midIdx = Math.floor(roadGrade.line.length / 2);
      const localGround = roadGrade.elevationsMeters[midIdx] + 25;
      expect(
        Math.abs(earthworkHeight([roadGrade], localGround, roadGrade.line[midIdx]) - localGround)
      ).toBeLessThanOrEqual(1.5001);
    }
    expect(metrics.orphanAccessLegs).toBe(0);
    // R1: castle stays anchored on the stronghold rock brow (`castleOffRock === 0`).
    const tiers = castleTiersFromEarthworks(relief?.earthworks ?? []);
    const summitPoly = tiers.length > 1 ? { outer: tiers[0].outline, holes: [] } : castle!.boundary;
    const onRock = regionBoolean([summitPoly], [{ outer: rock!.brow, holes: [] }], "intersection");
    const onRockShare = onRock.reduce((sum, p) => sum + Math.abs(regionArea(p)), 0) / Math.abs(regionArea(summitPoly));
    expect(onRockShare).toBeGreaterThanOrEqual(0.9);
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(detectWallWaterViolations(doc, 2.0)).toEqual([]);
    // R2: castle sits near the map centre (`<= 80 m`) when unobstructed by water.
    expect(metrics.castleCenterOffsetMeters).toBeLessThanOrEqual(80);
    // R3: circular town draft and urban blocks are removed for forts.
    expect(metrics.hasCircularTownDraft).toBe(false);
    expect(doc.generation?.blocks).toEqual([]);
    assertRoadsConnectedAndReachEdge(doc);
    expect(metrics.steepNonApproachRoads).toBeGreaterThanOrEqual(0);
    expect(metrics.steepCampBuildings).toBeGreaterThanOrEqual(0);
  });

  it("measures redesign metrics across representative fort archetypes", () => {
    const cases = [
      { seed: "h6-standalone-spur-fort-0", fortTerrain: "spur-fort" as const, fortRelief: "upland" as const },
      { seed: "h6-standalone-summit-crag-0", fortTerrain: "summit-crag" as const, fortRelief: "mountain" as const },
      { seed: "h6-standalone-crag-and-tail-0", fortTerrain: "crag-and-tail" as const, fortRelief: "upland" as const }
    ];
    for (const c of cases) {
      const doc = generateStandaloneFort({ ...c, population: 250 });
      const metrics = evaluateFortSiteRedesignMetrics(doc);
      const rock = strongholdRock(doc);
      if (process.env.CE_REDESIGN_LOG) {
        console.log(`R0/R1 ${c.seed} metrics:`, JSON.stringify(metrics));
      }
      expect(doc.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
      expect(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).toBeDefined();
      expect(rock?.access ?? []).toEqual([]);
      expect(metrics.orphanAccessLegs).toBe(0);
      expect(metrics.castleCenterOffsetMeters).toBeLessThanOrEqual(80);
      expect(metrics.hasCircularTownDraft).toBe(false);
      expect(doc.generation?.blocks).toEqual([]);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(detectWallWaterViolations(doc, 2.0)).toEqual([]);
      assertRoadsConnectedAndReachEdge(doc);
    }
  });

  it("avoids water cleanly on river-bend and coastal-headland forts while keeping wall-water violations at zero (R2)", () => {
    for (const c of [
      {
        seed: "r2-river-bend-0",
        fortTerrain: "river-bend" as const,
        fortRelief: "upland" as const,
        route: "river" as const
      },
      {
        seed: "r2-coastal-headland-0",
        fortTerrain: "coastal-headland" as const,
        fortRelief: "upland" as const,
        route: "coast" as const
      }
    ]) {
      const doc = generateStandaloneFort({ ...c, population: 250 });
      const metrics = evaluateFortSiteRedesignMetrics(doc);
      expect(doc.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
      expect(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).toBeDefined();
      expect(metrics.orphanAccessLegs).toBe(0);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(detectWallWaterViolations(doc, 2.0)).toEqual([]);
      assertRoadsConnectedAndReachEdge(doc);
      // The river's valley does not grade the rock down under the castle: every tier's floor is the ground there.
      const terrain = vectorTerrain(doc);
      for (const tier of castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []))
        expect(terrain.heightAt(polygonCentroid(tier.outline))).toBeCloseTo(tier.levelMeters, 0);
    }
  });

  it("keeps a river-bend castle on its rock instead of on the river's valley floor (seed 933va1)", () => {
    const doc = generateStandaloneFort({
        seed: "933va1",
        fortTerrain: "river-bend",
        fortRelief: "upland",
        population: 800,
        route: "through"
      }),
      rock = strongholdRock(doc)!,
      terrain = vectorTerrain(doc),
      tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []);
    expect(terrain.heightAt(polygonCentroid(rock.brow))).toBeGreaterThan(rock.summitMeters - 15);
    expect(tiers.length).toBeGreaterThan(1);
    for (const tier of tiers) expect(terrain.heightAt(polygonCentroid(tier.outline))).toBeCloseTo(tier.levelMeters, 0);
    // No gate plateau below the gate ward (N2): the road turns along the slope past the curtain and comes down from the
    // gate on a bank, instead of dropping 26 m in 13 m off the gate's front.
    const near = samplePath(doc.paths[`${CASTLE_FEATURE_ID}:approach`])
      .filter(s => s.distance <= 60)
      .map(s => s.point);
    for (let i = 1; i < near.length; i++) {
      const run = Math.hypot(near[i][0] - near[i - 1][0], near[i][1] - near[i - 1][1]);
      if (run > 1) expect(Math.abs(terrain.heightAt(near[i]) - terrain.heightAt(near[i - 1])) / run).toBeLessThan(0.5);
    }
  });

  it("lays outposts along a mountain fort's way up and the same again when the castle is laid anew (scattered castle N4-2)", () => {
    const doc = generateStandaloneFort({
        seed: "n4-spur-fort-mountain-0",
        fortTerrain: "spur-fort",
        fortRelief: "mountain",
        population: 250
      }),
      route = castleOutpostSearchInput(doc)!.route,
      outposts = castleOutpostsFromEarthworks(doc.environment!.relief!.earthworks, route),
      terrain = vectorTerrain(doc);
    expect(outposts.filter(o => o.kind !== "tower").length).toBeGreaterThanOrEqual(2);
    expect(validateVectorDocument(doc)).toEqual([]);
    for (const o of outposts) expect(castleOutpostFloorHolds(o, route, terrain.heightAt)).toBe(true);
    // The forest and everything laid after the castle keep off them.
    const reserve = castleOutpostReserve(doc);
    expect(reserve).toHaveLength(outposts.length);
    expect(featureReservations(doc)).toEqual(expect.arrayContaining(reserve));
    expect(regionsOverlap(forestReservations(doc), reserve, 1)).toBe(false);

    const restyled = restyleVectorCastle(doc, "auto")!;
    expect(castleOutpostsFromEarthworks(restyled.environment!.relief!.earthworks, route)).toEqual(outposts);
    expect(validateVectorDocument(restyled)).toEqual([]);

    // Drawn (N4-3): the way up passes through each gate and ward, which stand across it, down from the main gate.
    const drawn = vectorCastleOutposts(doc);
    expect(drawn.map(o => o.works.id)).toEqual(outposts.map(o => o.id));
    expect(castleOutpostWarnings(doc)).toEqual([]);
    for (const { works, kit } of drawn) {
      expect(works.orphan).toBe(false);
      if (works.kind === "gate") expect(kit.input.gates).toHaveLength(1);
      if (works.kind === "ward") expect(kit.input.gates).toHaveLength(2);
      if (works.kind === "tower") expect(kit.input.towers).toHaveLength(1);
    }
    // The way up moved off them by hand: their gates are left out and each is reported until the castle is laid anew.
    const moved = structuredClone(doc),
      approach = moved.paths[`${CASTLE_FEATURE_ID}:approach`];
    if (approach.source.kind !== "curve") throw new Error("approach");
    const shift = (p: Point): Point => [p[0] + 60, p[1] + 60];
    approach.source.segments = approach.source.segments.map(seg =>
      seg.kind === "line"
        ? { ...seg, from: shift(seg.from), to: shift(seg.to) }
        : {
            ...seg,
            from: shift(seg.from),
            to: shift(seg.to),
            control1: shift(seg.control1),
            control2: shift(seg.control2)
          }
    );
    approach.revision += 1;
    const passes = outposts.filter(o => o.kind !== "tower");
    expect(castleOutpostWarnings(moved).map(w => w.entityId)).toEqual(passes.map(o => o.id));
    expect(castleOutpostWarnings(moved).every(w => w.code === "castle-outpost-orphan")).toBe(true);
  });
});

describe("castle scarp K3 (docs/plan/ce-meshless-fort-castle-scarp.md §7.6–§7.8)", () => {
  it("cuts the ground outside a stepped fort's curtain away below its floors, and lays it again on a restyle", () => {
    const doc = generateStandaloneFort({
      seed: "scarp-summit-crag-mountain-0",
      fortTerrain: "summit-crag",
      fortRelief: "mountain",
      population: 250
    });
    expect(validateVectorDocument(doc)).toEqual([]);
    const relief = doc.environment!.relief!,
      scarp = relief.earthworks.find(w => w.kind === "scarp");
    expect(scarp?.id).toBe(`${CASTLE_FEATURE_ID}:scarp`);
    if (scarp?.kind !== "scarp") return;
    const ring = samplePath(doc.paths[`${CASTLE_FEATURE_ID}:curtain`]).map(s => s.point);
    ring.pop();
    const h = vectorTerrain(doc).heightAt,
      before = vectorTerrain({
        ...doc,
        environment: {
          ...doc.environment!,
          relief: { ...relief, earthworks: relief.earthworks.filter(w => w.kind !== "scarp" && !w.id.includes("neck")) }
        }
      }).heightAt,
      inside = (p: Point) => {
        let hit = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
          if (
            ring[i][1] > p[1] !== ring[j][1] > p[1] &&
            p[0] < ((ring[j][0] - ring[i][0]) * (p[1] - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]
          )
            hit = !hit;
        return hit;
      },
      opened = (p: Point) => (scarp.openings ?? []).some(o => o.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 30));
    let counted = 0,
      fallen = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1) continue;
      const p: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let n: Point = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
      if (inside([p[0] + n[0], p[1] + n[1]])) n = [-n[0], -n[1]];
      const out: Point = [p[0] + n[0] * 10, p[1] + n[1] * 10];
      // The castle's inside stays as it was laid.
      const floor: Point = [p[0] - n[0] * 2, p[1] - n[1] * 2];
      expect(h(floor)).toBeCloseTo(before(floor), 6);
      if (inside(out) || opened(out)) continue;
      counted++;
      if (h(floor) - h(out) >= 3) fallen++;
    }
    expect(counted).toBeGreaterThan(10);
    // §4 as K6 set it from the real castles (§18.4): 10 m outside the wall the ground has fallen 3 m or more on all
    // but 40% at most (the gentle side by the gate keeps its slope); it stayed level on 77% before the scarp, K0.
    expect(fallen / counted).toBeGreaterThanOrEqual(0.6);
    const restyled = restyleVectorCastle(doc, "auto");
    expect(
      restyled?.environment?.relief?.earthworks.filter(w => w.id === `${CASTLE_FEATURE_ID}:scarp`).length ?? 0
    ).toBe(1);
  });

  it("draws a hill fort's earth scarp in bare earth in 3D and with hachures in 2D (K4, §8)", () => {
    const doc = generateStandaloneFort({
      seed: "scarp-summit-crag-hill-0",
      fortTerrain: "summit-crag",
      fortRelief: "hill",
      population: 250
    });
    const scarp = doc.environment!.relief!.earthworks.find(w => w.kind === "scarp");
    expect(scarp?.kind === "scarp" && scarp.face).toBe("earth");
    if (scarp?.kind !== "scarp") return;
    const data = vectorRenderData(doc),
      colors = data.terrain!.colors!;
    let earth = 0;
    for (let i = 0; i < colors.length; i += 3)
      if (Math.abs(colors[i] - 0.72) < 1e-6 && Math.abs(colors[i + 1] - 0.62) < 1e-6) earth++;
    expect(earth).toBeGreaterThan(20);
    // Every brow where the face falls draws a hachure from it.
    const brows = scarpBrows(scarp, vectorTerrain(doc).heightAt, 2.5),
      starts = (data.cliffHachures ?? []).map(([p]) => p);
    expect(brows.length).toBeGreaterThan(10);
    for (const { point } of brows)
      expect(starts.some(p => Math.hypot(p[0] - point[0], p[1] - point[1]) < 1e-6)).toBe(true);
  });
});
