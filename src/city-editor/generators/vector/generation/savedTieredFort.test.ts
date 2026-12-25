/**
 * A fort saved before 2026-12-23, when a hill was raised for its castle (docs/plan/ce-meshless-natural-fort-terrain.md
 * §8): nothing makes one any more, but it is drawn, checked and restyled as it was.
 */
import { describe, expect, it } from "vitest";
import saved from "@/city-editor/data/fixtures/tiered-fort-crag-and-tail-20261223.json";
import hill from "@/city-editor/data/fixtures/tiered-fort-mesa-hill-20261223.json";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { forestReservations } from "@/city-editor/generators/vector/forest";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { scarpBrows } from "@/city-editor/generators/vector/terrain/scarp";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { vectorCastleAssembly } from "./castleKitAssembly";
import { castleOutpostFloorHolds, castleOutpostReserve, castleOutpostsFromEarthworks } from "./castleOutposts";
import { castleOutpostWarnings, vectorCastleOutposts } from "./castleOutpostWorks";
import { vectorFortFacilityLayout } from "./castlePlan";
import { CASTLE_SCARP_ID } from "./castleScarp";
import { castleTierLevelAt, castleTierParent } from "./castleTierPlan";
import { castleTiersFromEarthworks } from "./castleTiers";
import { castleOutpostSearchInput, restyleVectorCastle } from "./castleWorks";

const tieredFort = () => structuredClone(saved) as unknown as VectorCityDocument;

describe("a fort saved with its castle on tiers", () => {
  it("is valid and draws its castle on its tiers", () => {
    const doc = tieredFort(),
      tiers = castleTiersFromEarthworks(doc.environment!.relief!.earthworks),
      { baseMeters, input } = vectorCastleAssembly(doc)!;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(detectWallWaterViolations(doc, 2)).toEqual([]);
    expect(tiers).toHaveLength(8);
    for (const tier of tiers.slice(1))
      expect(tier.levelMeters).toBeLessThan(castleTierParent(tiers, tier)!.levelMeters);
    expect(new Set(input.walls.map(w => Math.round((w.baseMeters ?? 0) * 10))).size).toBeGreaterThan(1);
    expect((input.bridges ?? []).filter(b => b.kind === "stair").length).toBeGreaterThanOrEqual(tiers.length - 1);
    expect(vectorFortFacilityLayout(doc)!.unplacedOnTiers ?? []).toEqual([]);
    for (const b of input.buildings) {
      const centre = polygonCentroid(b.outline.map(([x, y]): Point => [x, -y]));
      expect(tiers.some(t => pointInPolygon(centre, t.outline))).toBe(true);
      expect(b.baseMeters ?? 0).toBeCloseTo(castleTierLevelAt(tiers, centre) - baseMeters, 6);
    }
  });

  it("keeps its outposts along the way up, and lays them and its scarp again on a restyle", () => {
    const doc = tieredFort(),
      { route } = castleOutpostSearchInput(doc)!,
      outposts = castleOutpostsFromEarthworks(doc.environment!.relief!.earthworks, route),
      { heightAt } = vectorTerrain(doc),
      reserve = castleOutpostReserve(doc);
    expect(outposts).toHaveLength(4);
    for (const o of outposts) expect(castleOutpostFloorHolds(o, route, heightAt)).toBe(true);
    expect(featureReservations(doc)).toEqual(expect.arrayContaining(reserve));
    expect(regionsOverlap(forestReservations(doc), reserve, 1)).toBe(false);
    expect(castleOutpostWarnings(doc)).toEqual([]);
    for (const { works, kit } of vectorCastleOutposts(doc))
      expect(kit.input.gates, works.id).toHaveLength(works.kind === "gate" ? 1 : 2);

    const works = restyleVectorCastle(doc, "auto")!.environment!.relief!.earthworks;
    expect(castleOutpostsFromEarthworks(works, route)).toEqual(outposts);
    expect(works.filter(w => w.id === CASTLE_SCARP_ID)).toEqual(
      doc.environment!.relief!.earthworks.filter(w => w.id === CASTLE_SCARP_ID)
    );
  });

  it("reports the outposts its way up was moved off by hand", () => {
    const doc = tieredFort(),
      approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
      shift = (p: Point): Point => [p[0] + 60, p[1] + 60];
    if (approach.source.kind !== "curve") throw new Error("approach");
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
    approach.revision++;
    const codes = castleOutpostWarnings(doc).map(w => w.code);
    expect(codes.length).toBeGreaterThanOrEqual(3);
    expect(new Set(codes)).toEqual(new Set(["castle-outpost-orphan"]));
  });

  it("draws a hill's earth scarp in bare earth in 3D and with hachures in 2D (castle scarp §8)", () => {
    const doc = structuredClone(hill) as unknown as VectorCityDocument,
      scarp = doc.environment!.relief!.earthworks.find(w => w.kind === "scarp");
    if (scarp?.kind !== "scarp") throw new Error("scarp");
    expect(scarp.face).toBe("earth");
    const data = vectorRenderData(doc),
      colors = data.terrain!.colors!;
    let earth = 0;
    for (let i = 0; i < colors.length; i += 3)
      if (Math.abs(colors[i] - 0.72) < 1e-6 && Math.abs(colors[i + 1] - 0.62) < 1e-6) earth++;
    expect(earth).toBeGreaterThan(20);
    const brows = scarpBrows(scarp, vectorTerrain(doc).heightAt, 2.5),
      starts = (data.cliffHachures ?? []).map(([p]) => p);
    expect(brows.length).toBeGreaterThan(10);
    for (const { point } of brows)
      expect(starts.some(p => Math.hypot(p[0] - point[0], p[1] - point[1]) < 1e-6)).toBe(true);
  });
});
