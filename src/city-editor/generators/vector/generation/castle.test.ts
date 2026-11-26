import { describe, expect, it } from "vitest";
import { vectorRenderData } from "../../../renderers/vector/renderData";
import { defaultGenerationSettings } from "../../generation/settings";
import { defaultPopulationSettings } from "../../populationPlan";
import { vectorTerrain } from "../terrain";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "./castle";
import { vectorCastleChoice } from "./castleChoice";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };
function city(
  seed: string,
  moat = false,
  historicalPeriod: "highMedieval" | "earlyMedieval" = "highMedieval",
  relief: { elevationPreset?: "slope"; elevationRelief?: number } = {}
) {
  const settings = {
    ...defaultGenerationSettings(),
    population: defaultPopulationSettings(5000),
    historicalPeriod,
    moats: { castle: moat },
    ...relief
  };
  settings.config = { ...settings.config, features: { ...settings.config.features, citadel: true } };
  const wall = vectorWallChoice(settings, seed, historicalPeriod),
    skeleton = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
      ...DEFAULT_VECTOR_GENERATION,
      seed,
      ...wall
    });
  return {
    wall,
    skeleton,
    urban: generateVectorUrban(skeleton.document, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 })
  };
}

describe("meshless castle from the mesh editor's citadel settings (feature parity P4e)", () => {
  it("reads the citadel, castle settings and castle moat", () => {
    const base = defaultGenerationSettings();
    expect(vectorCastleChoice(base)).toBeUndefined();
    base.config.features.citadel = true;
    expect(
      vectorCastleChoice({
        ...base,
        moats: { castle: true },
        castle: { position: "edge", relationship: "auto", form: "auto", size: "small" }
      })
    ).toEqual({
      position: "edge",
      size: "small",
      moat: true
    });
  });

  it("raises a walled castle with a gate inside the town and keeps the town housed", () => {
    const { wall, skeleton, urban } = city("k2", true),
      castle = urban.environment!.features[CASTLE_FEATURE_ID];
    expect(wall.castle).toBeDefined();
    expect(urban.regions[CASTLE_SITE_ID]).toBeUndefined();
    expect(castle.kind).toBe("castle");
    expect(urban.paths[`${CASTLE_FEATURE_ID}:curtain`].role).toBe("wall");
    expect(urban.paths[`${CASTLE_FEATURE_ID}:moat`].role).toBe("river");
    expect(Object.values(urban.connections.gates).some(g => g.wallPathId === `${CASTLE_FEATURE_ID}:curtain`)).toBe(
      true
    );
    expect(castle.pieces.filter(p => p.role === "structure").length).toBeGreaterThan(0);
    // The castle's paths are generation output, so a new generation removes it with them.
    for (const id of castle.pathIds) expect(skeleton.document.generation!.pathRevisions[id]).toBe(0);
    expect(urban.urban!.report.unplacedPopulation).toBe(0);
  });

  it("raises an early medieval castle's motte as earthworks, its keep on the summit (natural relief P8g)", () => {
    const { urban } = city("k2", false, "earlyMedieval"),
      works = urban.environment!.relief!.earthworks,
      mound = works.find(w => w.kind === "mound"),
      ditch = works.find(w => w.kind === "ditch");
    expect(mound?.kind).toBe("mound");
    expect(ditch?.kind).toBe("ditch");
    if (mound?.kind !== "mound" || ditch?.kind !== "ditch") return;
    const ground = vectorTerrain(urban).heightAt;
    // A mound some 5 to 9 m over its foot, with its ditch cut below the ground round it.
    expect(
      ground(mound.center) - ground([mound.center[0] + mound.baseRadiusMeters + 12, mound.center[1]])
    ).toBeGreaterThan(4);
    const lip = ditch.line[0],
      out: [number, number] = [
        mound.center[0] + (lip[0] - mound.center[0]) * 1.6,
        mound.center[1] + (lip[1] - mound.center[1]) * 1.6
      ];
    expect(ground(lip)).toBeCloseTo(ditch.floorMeters, 0);
    expect(ditch.floorMeters).toBeLessThan(ground(out) - 1);
    const keep = vectorRenderData(urban).surfaces.find(
      s => s.id.startsWith(`${CASTLE_FEATURE_ID}:piece`) && s.heightMeters === 12
    );
    expect(keep?.elevationMeters).toBeGreaterThanOrEqual(mound.summitMeters - 0.5);
  });

  it("sites a stone castle at the upper end of a slope", () => {
    const { urban } = city("k2", false, "highMedieval", { elevationPreset: "slope", elevationRelief: 3 }),
      castle = urban.environment!.features[CASTLE_FEATURE_ID],
      ground = vectorTerrain(urban).heightAt,
      ring = castle.boundary.outer,
      centre: [number, number] = [
        ring.reduce((n, p) => n + p[0], 0) / ring.length,
        ring.reduce((n, p) => n + p[1], 0) / ring.length
      ];
    expect(ground(centre)).toBeGreaterThan(ground(urban.site!.center) + 5);
  });
});
