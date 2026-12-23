import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { fortCurtainRing, generateAuditFort } from "@/city-editor/generators/vector/validation/fortAuditSample";
import { curtainMetrics } from "@/city-editor/generators/vector/validation/fortCurtainMetrics";
import { castleSite } from "@/city-editor/generators/vector/validation/naturalTerrainMetrics";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { CASTLE_FEATURE_ID, restyleVectorCastle, vectorCastleAssembly, vectorFortFacilityLayout } from "./castle";
import { CASTLE_COURT_ID, footWall } from "./castleFooting";
import { CASTLE_SCARP_ID } from "./castleScarp";
import { FORT_WAY_ID } from "./naturalFort";
import { findNaturalFortSite } from "./naturalFortSite";

const FORTS = [
  ["spur-fort", "upland", "plain"],
  ["coastal-headland", "hill", "coast"],
  ["mesa", "mountain", "plain"]
] as const;

describe("a castle on natural ground (natural fort terrain N2)", () => {
  it.each(FORTS)("%s %s: stands on the ground, which is levelled for its court alone", (landform, relief, route) => {
    const doc = generateAuditFort(`n2-${landform}`, landform, relief, route, "natural"),
      ring = fortCurtainRing(doc)!,
      works = doc.environment!.relief!.earthworks,
      ground = vectorTerrain(doc).heightAt,
      bare = vectorTerrain({
        ...doc,
        environment: { ...doc.environment!, relief: { ...doc.environment!.relief!, earthworks: [] } }
      }).heightAt;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(detectWallWaterViolations(doc, 2)).toEqual([]);
    expect(works.length).toBeLessThanOrEqual(4);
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

  it("keeps its footings and earthworks through a restyle", () => {
    const doc = generateAuditFort("n2-restyle", "crag-and-tail", "upland", "plain", "natural"),
      again = restyleVectorCastle(doc, "concentric")!;
    expect(validateVectorDocument(again)).toEqual([]);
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
    expect(site.way[0]).toEqual(site.gate);
    expect(Math.max(...site.way.at(-1)!.map(Math.abs))).toBeCloseTo(500, 3);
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
  const doc = generateAuditFort("n2-river", "river-bend", "upland", "river", "natural"),
    terrain = vectorTerrain(doc);
  for (const id of [FORT_WAY_ID, `${CASTLE_FEATURE_ID}:approach`])
    for (const { point } of samplePath(doc.paths[id])) expect(terrain.waterAt(point)).toBeNull();
});
