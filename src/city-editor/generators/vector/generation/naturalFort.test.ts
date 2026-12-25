import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { heldRoadLevel } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { verifyFortApproach } from "@/city-editor/generators/vector/validation/fortApproach";
import { fortCurtainRing, generateAuditFort } from "@/city-editor/generators/vector/validation/fortAuditSample";
import { curtainMetrics } from "@/city-editor/generators/vector/validation/fortCurtainMetrics";
import { castleSite } from "@/city-editor/generators/vector/validation/naturalTerrainMetrics";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { CASTLE_COURT_ID, footWall } from "./castleFooting";
import { CASTLE_FEATURE_ID, FORT_GATE_BRIDGE_ID } from "./castleIds";
import { vectorCastleAssembly } from "./castleKitAssembly";
import { vectorFortFacilityLayout } from "./castlePlan";
import { CASTLE_SCARP_ID } from "./castleScarp";
import { restyleVectorCastle } from "./castleWorks";
import { FORT_WAY_ID } from "./naturalFort";
import { findNaturalFortSite } from "./naturalFortSite";
import { vectorUrbanFingerprint } from "./urbanState";

const FORTS = [
  ["spur-fort", "upland", "plain"],
  ["coastal-headland", "hill", "coast"],
  ["mesa", "mountain", "plain"]
] as const;

describe("a castle on natural ground (natural fort terrain N2)", () => {
  it.each(FORTS)("%s %s: stands on the ground, which is levelled for its court alone", (landform, relief, route) => {
    const doc = generateAuditFort(`n2-${landform}`, landform, relief, route),
      ring = fortCurtainRing(doc)!,
      works = doc.environment!.relief!.earthworks,
      ground = vectorTerrain(doc).heightAt,
      bare = vectorTerrain({
        ...doc,
        environment: { ...doc.environment!, relief: { ...doc.environment!.relief!, earthworks: [] } }
      }).heightAt;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(detectWallWaterViolations(doc, 2)).toEqual([]);
    // A roadbed is graded for each road; the castle's own works are few.
    expect(works.filter(w => w.kind !== "road-grade").length).toBeLessThanOrEqual(4);
    expect(works.map(w => w.id)).toEqual(expect.arrayContaining([CASTLE_COURT_ID, CASTLE_SCARP_ID]));
    // A cart comes up to it over the land as it lies.
    expect(castleSite(bare, ring, 340)!.detours[1]).not.toBeNull();
    expect(doc.paths[FORT_WAY_ID]).toBeDefined();
    expect(curtainMetrics(doc, ring, []).scarpDistance).toBeLessThanOrEqual(15);

    const { baseMeters, input, terrace } = vectorCastleAssembly(doc)!;
    expect(terrace).toBeUndefined();
    for (const wall of input.walls)
      wall.line.slice(1).forEach(([x, y], i) => {
        const [px, py] = wall.line[i],
          foot = baseMeters + (wall.baseMeters ?? 0),
          h = ground([(x + px) / 2, -(y + py) / 2]);
        // Neither buried nor left hanging: its masonry reaches down to the ground.
        expect(foot).toBeGreaterThan(h - 2.6);
        expect(foot - (wall.segmentSkirtMeters?.[i] ?? wall.skirtMeters ?? 0)).toBeLessThan(h);
      });
    const facilities = vectorFortFacilityLayout(doc)!.facilities;
    expect(facilities.length).toBeGreaterThan(4);
    for (const f of facilities)
      for (const p of f.footprint) {
        expect(pointInPolygon(p, ring)).toBe(true);
        const floor = baseMeters + f.elevationMeters;
        expect(floor).toBeGreaterThan(ground(p) - 2);
        expect(floor - f.foundationSkirtMeters).toBeLessThan(ground(p));
      }
  });

  it.each(FORTS)("%s %s: carts reach the gate, and its roads have one height in the plan and in 3D", (...asked) => {
    const doc = generateAuditFort(`n2-${asked[0]}`, ...asked),
      { roadLevelAt } = vectorTerrain(doc),
      streets = vectorRenderData(doc).reliefRoads!.streets,
      approachId = `${CASTLE_FEATURE_ID}:approach`,
      roads = Object.values(doc.paths).filter(p => p.role === "road");
    for (const road of roads) {
      const points = samplePath(road)
          .filter((s, i, all) => i === 0 || Math.floor(s.distance / 10) > Math.floor(all[i - 1].distance / 10))
          .map(s => s.point),
        levels = points.map(p => roadLevelAt(p)!);
      points.slice(1).forEach((p, i) => {
        const run = Math.hypot(p[0] - points[i][0], p[1] - points[i][1]);
        if (run > 5)
          expect(Math.abs(levels[i + 1] - levels[i]) / run, road.id).toBeLessThan(road.id === approachId ? 0.16 : 0.11);
      });
      for (const p of points) {
        const drawn = streets.roadAt(p);
        if (drawn !== null) expect(Math.abs(drawn - roadLevelAt(p)!), road.id).toBeLessThan(0.1);
      }
    }
    // No forest stands on a road.
    const forest = doc.environment!.forest!.regions;
    for (const road of roads) expect(regionsOverlap(forest, [pathSurface(road)], 1), road.id).toBe(false);
    // Every road leads to the gate, and one leaves the map.
    const reached = new Set([approachId]);
    for (let grown = true; grown; ) {
      grown = false;
      for (const { anchors } of Object.values(doc.connections.nodes))
        if (anchors.some(a => reached.has(a.pathId)))
          for (const { pathId } of anchors)
            if (!reached.has(pathId)) {
              reached.add(pathId);
              grown = true;
            }
    }
    expect(roads.filter(r => !reached.has(r.id)).map(r => r.id)).toEqual([]);
    expect(
      Math.max(...samplePath(doc.paths[FORT_WAY_ID]).map(s => Math.max(...s.point.map(Math.abs))))
    ).toBeGreaterThan(doc.frame.extentMeters / 2 - 5);
  });

  it("bridges the ditch before its gate with a dry bridge at the road's height, drawn alike in the plan and in 3D", () => {
    const doc = generateAuditFort("scarp-mesa-mountain-0", "mesa", "mountain", "plain"),
      check = (fort: typeof doc) => {
        const data = vectorRenderData(fort),
          terrain = vectorTerrain(fort),
          [bridge] = terrain.dryBridges;
        expect(fort.connections.bridges[FORT_GATE_BRIDGE_ID].roadPathId).toBe(`${CASTLE_FEATURE_ID}:approach`);
        expect(bridge.clear).toBe(true);
        // The road's bed leaves off at its ends, level with it.
        for (const [i, end] of [bridge.from, bridge.to].entries())
          expect(heldRoadLevel(fort.environment!.relief!.earthworks, end)).toBeCloseTo(bridge.deckMeters[i], 2);
        expect(data.surfaces.some(s => s.id === FORT_GATE_BRIDGE_ID)).toBe(true);
        expect(data.structures!.some(s => s.owner === FORT_GATE_BRIDGE_ID && s.dryBridge)).toBe(true);
        expect(vectorCastleAssembly(fort)!.gateWorks.bridges.filter(b => b.kind !== "drawbridge")).toEqual([]);
        expect(
          verifyFortApproach(
            fort,
            data.surfaces
              .filter(s => s.id.startsWith(CASTLE_FEATURE_ID) && s.kind !== "road" && s.pieceRole !== "ground")
              .flatMap(s => s.polygons)
          ).filter(v => v.subject.startsWith("bridge"))
        ).toEqual([]);
        return fort.connections.bridges[FORT_GATE_BRIDGE_ID];
      };
    // The page adopts a restyled city's fingerprint.
    const restyled = restyleVectorCastle(doc, "auto")!;
    restyled.urban!.adoptedFingerprint = vectorUrbanFingerprint(restyled);
    expect(check(restyled)).toEqual(check(doc));
  });

  it("keeps its footings and earthworks through a restyle", () => {
    const doc = generateAuditFort("n2-restyle", "crag-and-tail", "upland", "plain"),
      again = restyleVectorCastle(doc, "concentric")!;
    // The page adopts the restyled city's fingerprint; nothing else is amiss.
    expect(validateVectorDocument(again)).toEqual(["urban-ownership"]);
    expect(again.environment!.relief!.earthworks.find(w => w.id === CASTLE_COURT_ID)).toEqual(
      doc.environment!.relief!.earthworks.find(w => w.id === CASTLE_COURT_ID)
    );
    expect(new Set(vectorCastleAssembly(again)!.input.walls.map(w => w.baseMeters ?? 0)).size).toBeGreaterThan(2);
    expect(again.environment!.features[CASTLE_FEATURE_ID].boundary).toEqual(
      doc.environment!.features[CASTLE_FEATURE_ID].boundary
    );
  });
});

describe("a natural fort's site", () => {
  const land = (heightAt: (p: [number, number]) => number) => ({
    heightAt: heightAt as (p: number[]) => number,
    wetAt: () => false,
    extentMeters: 1000,
    areaM2: 6000,
    precinctMeters: 8
  });

  it("takes the top of a ridge and lets the way come up its easy end", () => {
    // A ridge along x: steep to both sides, easy along its crest to the east.
    const site = findNaturalFortSite(
      land(([x, y]) => 60 * Math.exp(-((y / 70) ** 2)) - Math.max(0, x) * 0.05 - Math.max(0, -x - 80) * 0.6)
    )!;
    expect(Math.abs(site.ring.reduce((sum, p) => sum + p[1], 0) / site.ring.length)).toBeLessThan(15);
    expect(site.gate[0]).toBeGreaterThan(site.ring.reduce((sum, p) => sum + p[0], 0) / site.ring.length);
    expect(site.approach[0]).toEqual(site.gate);
    expect(Math.max(...site.road.at(-1)!.map(Math.abs))).toBeCloseTo(500, 3);
  });

  it("finds none where no cart gets up, unless any way will do", () => {
    // Slopes of 40% on every side, all the way to the edge.
    const cone = land(([x, y]) => 300 - 0.4 * Math.max(Math.abs(x), Math.abs(y)));
    expect(findNaturalFortSite(cone)).toBeUndefined();
    expect(findNaturalFortSite(cone, true)?.wayGrade).toBeGreaterThan(0.15);
  });

  it("steps a wall down a slope, level through its gate", () => {
    const ring: [number, number][] = [
        [0, 0],
        [60, 0],
        [60, 40],
        [0, 40]
      ],
      wall = footWall(ring, [{ point: [30, 0], level: 15 }], p => p[0] * 0.5);
    expect([wall.levelAt([26, 0]), wall.levelAt([34, 0])]).toEqual([15, 15]);
    for (const x of [3, 12, 48, 57]) {
      expect(wall.levelAt([x, 40])).toBeGreaterThanOrEqual(x * 0.5 - 0.01);
      expect(wall.levelAt([x, 40])).toBeLessThan(x * 0.5 + 4);
    }
  });
});

it("draws the way through a castle's gate without water under it", () => {
  const doc = generateAuditFort("n2-river", "river-bend", "upland", "river"),
    terrain = vectorTerrain(doc);
  for (const id of [FORT_WAY_ID, `${CASTLE_FEATURE_ID}:approach`])
    for (const { point } of samplePath(doc.paths[id])) expect(terrain.waterAt(point)).toBeNull();
});
