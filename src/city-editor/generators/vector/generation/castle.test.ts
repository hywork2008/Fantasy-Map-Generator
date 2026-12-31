import { describe, expect, it } from "vitest";
import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/generators/castlePatterns";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { cellHouseCount, cellHouseRing } from "@/city-editor/generators/vector/fabric/pack";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { CastleSettings } from "@/city-editor/types/castle";
import { vectorCastleChoice, vectorFortChoice } from "./castleChoice";
import { vectorCastleGlacis } from "./castleGlacis";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "./castleIds";
import { vectorCastleAssembly } from "./castleKitAssembly";
import { castleCurtainInset, vectorCastleProfile } from "./castleProfile";
import { siteScore } from "./castleSite";
import { restyleVectorCastle } from "./castleWorks";
import { dispatchVectorGeneration } from "./dispatch";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };
function city(
  seed: string,
  moat = false,
  historicalPeriod: "highMedieval" | "earlyMedieval" = "highMedieval",
  relief: { elevationPreset?: "slope"; elevationRelief?: number } = {},
  castle?: Partial<CastleSettings>
) {
  const settings = {
    ...defaultGenerationSettings(),
    population: defaultPopulationSettings(5000),
    historicalPeriod,
    moats: { castle: moat },
    ...relief,
    ...(castle ? { castle } : {})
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
    // On the town wall its moat runs along its town side only, ending short of the town wall, and its road bridges it.
    expect(pathIsClosed(urban.paths[`${CASTLE_FEATURE_ID}:curtain`])).toBe(false);
    expect(pathIsClosed(urban.paths[`${CASTLE_FEATURE_ID}:moat`])).toBe(false);
    const townWall = urban.paths["auto-wall"],
      moatEnds = [
        samplePath(urban.paths[`${CASTLE_FEATURE_ID}:moat`])[0].point,
        samplePath(urban.paths[`${CASTLE_FEATURE_ID}:moat`]).at(-1)!.point
      ];
    for (const end of moatEnds)
      expect(
        Math.min(...samplePath(townWall).map(q => Math.hypot(q.point[0] - end[0], q.point[1] - end[1])))
      ).toBeGreaterThan(4);
    expect(Object.values(urban.connections.bridges).some(b => b.roadPathId === `${CASTLE_FEATURE_ID}:approach`)).toBe(
      true
    );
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
    // The bailey's own ditch outside its palisade, broken by a causeway where the road comes in.
    expect(works.some(w => w.id.startsWith(`${CASTLE_FEATURE_ID}:bailey-ditch`))).toBe(true);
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
    const data = vectorRenderData(urban),
      keep = data.surfaces.find(s => s.id.startsWith(`${CASTLE_FEATURE_ID}:piece`) && s.heightMeters === 12);
    expect(keep?.elevationMeters).toBeGreaterThanOrEqual(mound.summitMeters - 0.5);
    // The bailey sits on the natural ground rather than floating at the motte's summit, while the timber keep rises on
    // the mound above it.
    expect(data.castle!.baseMeters).toBeLessThan(mound.summitMeters - 3);
    const timberKeep = data.castle!.input.buildings.find(b => b.kind === "timber-keep");
    expect(timberKeep?.baseMeters).toBeGreaterThan(3);
  });

  it("stands a stone castle apart on the slope above the town, reached by a cart road (castle overhaul C7)", () => {
    const { urban } = city(
        "k2",
        false,
        "highMedieval",
        { elevationPreset: "slope", elevationRelief: 3 },
        // Asked for: beside a town wall a castle apart is never drawn.
        { placementMode: "detached" }
      ),
      castle = urban.environment!.features[CASTLE_FEATURE_ID],
      wall = samplePath(urban.paths["auto-wall"]).map(s => s.point),
      approach = samplePath(urban.paths[`${CASTLE_FEATURE_ID}:approach`]).map(s => s.point),
      ground = vectorTerrain(urban).heightAt;
    expect(urban.generation!.settings.castle?.placement).toBe("detached");
    // A neck ditch cuts it from the rising ground behind it.
    expect(urban.environment!.relief!.earthworks.some(w => w.id.startsWith(`${CASTLE_FEATURE_ID}:neck-ditch`))).toBe(
      true
    );
    expect(castle.boundary.outer.every(p => !pointInPolygon(p, wall))).toBe(true);
    // The road winds rather than runs straight up: no stretch between hairpins much steeper than a cart's grade.
    const grades = approach.slice(1).map((b, i) => {
      const a = approach[i],
        run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return run > 4 ? Math.abs(ground(b) - ground(a)) / run : 0;
    });
    expect(grades.filter(g => g > 0.2).length).toBeLessThanOrEqual(Math.ceil(grades.length * 0.15));
    // Its gate opens on its road, and the 3D view lays it out as it was raised.
    expect(Object.values(urban.connections.gates).some(g => g.wallPathId === `${CASTLE_FEATURE_ID}:curtain`)).toBe(
      true
    );
    const data = vectorRenderData(urban),
      { low, high } = vectorTerrain(urban).groundRange(castle.boundary.outer);
    expect(data.castle?.input.walls.length).toBeGreaterThan(0);
    // Its court is one level platform between its lowest and highest ground, built up on a stone terrace below and cut
    // into the slope above, not floated at its highest ground.
    expect(data.castle!.baseMeters).toBeGreaterThan(low + 0.5);
    expect(data.castle!.baseMeters).toBeLessThan(high - 0.5);
    expect(data.prisms?.some(p => p.id === `${CASTLE_FEATURE_ID}:terrace`)).toBe(true);
    // The terrain mesh itself is cut beneath the castle's curtain terrace so the uphill slope never pokes into the court.
    const curtainRing = samplePath(urban.paths[`${CASTLE_FEATURE_ID}:curtain`]).map(s => s.point);
    const courtPoints = data.terrain!.points.filter(([x, , y]) => pointInPolygon([x, y], curtainRing));
    expect(courtPoints.length).toBeGreaterThan(0);
    expect(Math.max(...courtPoints.map(p => p[1]))).toBeLessThanOrEqual(data.castle!.baseMeters);
  });

  it("sites a stone castle at the upper end of a slope", () => {
    const { urban } = city(
        "k2",
        false,
        "highMedieval",
        { elevationPreset: "slope", elevationRelief: 3 },
        // Asked for: beside a town wall a castle apart is never drawn.
        { placementMode: "detached" }
      ),
      castle = urban.environment!.features[CASTLE_FEATURE_ID],
      ground = vectorTerrain(urban).heightAt,
      ring = castle.boundary.outer,
      centre: [number, number] = [
        ring.reduce((n, p) => n + p[0], 0) / ring.length,
        ring.reduce((n, p) => n + p[1], 0) / ring.length
      ];
    expect(ground(centre)).toBeGreaterThan(ground(urban.site!.center) + 5);
  });
  it("arms every corner of a sampled curtain, whose corners repeat (castle overhaul C1)", () => {
    // `samplePath` ends one segment where the next begins: three of the four corners come twice.
    const ring: [number, number][] = [
      [0, 0],
      [40, 0],
      [40, 0],
      [40, 40],
      [40, 40],
      [0, 40],
      [0, 40]
    ];
    const plan = buildFortressPlanOnRing(ring, [20, 0], CASTLE_STYLE_PROFILES["bastion-citadel"]);
    expect(plan.towers.filter(t => t.kind === "star_bastion")).toHaveLength(4);
  });

  it("sites a castle that cuts an approach off elsewhere instead of failing the town (castle overhaul C1)", () => {
    // The standalone defaults with no river: this castle's first site blocked the streets (C0, 2026-11-27).
    const seed = "c0-0",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(1000),
        historicalPeriod: "highMedieval" as const
      };
    settings.config = withPortTargets({
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, citadel: true }
    });
    const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 });
    input.context.targetPopulation = 1000;
    const skeleton = generateVectorSkeleton(input, {
      ...DEFAULT_VECTOR_GENERATION,
      seed,
      ...vectorWallChoice(settings, seed, "highMedieval", frame.extentMeters)
    });
    const urban = generateVectorUrban(skeleton.document, {
      ...DEFAULT_VECTOR_URBAN,
      population: 1000,
      lotOccupancy: 1
    });
    expect(urban.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();
  });
  it("carries the town wall round a castle on its edge, the castle's own curtain on the town side (castle overhaul C1)", () => {
    const { urban } = city("k2"),
      castle = urban.environment!.features[CASTLE_FEATURE_ID],
      curtain = urban.paths[`${CASTLE_FEATURE_ID}:curtain`],
      wall = samplePath(urban.paths["auto-wall"]).map(s => s.point);
    expect(pathIsClosed(curtain)).toBe(false);
    // The town wall runs inside the precinct (on the castle's field-side curtain), and the precinct stands out of it.
    expect(wall.some(p => pointInPolygon(p, castle.boundary.outer))).toBe(true);
    expect(castle.boundary.outer.some(p => !pointInPolygon(p, wall))).toBe(true);
    // The castle's gate opens on its town side.
    expect(Object.values(urban.connections.gates).some(g => g.wallPathId === curtain.id)).toBe(true);
    expect(urban.urban!.report.unplacedPopulation).toBe(0);
  });
  // On relief a castle on the town's edge stood inside the wall: the wall was carried round no castle there, and an
  // age-of-exploration castle gave way to a medieval one, its esplanade with it (docs/analytics/ce-meshless-fmg-20261204.md).
  it("carries the town wall round a castle on its edge on relief too, on the highest ground the wall line offers", () => {
    const { urban } = city("k2", false, "highMedieval", { elevationPreset: "slope", elevationRelief: 1 }),
      castle = urban.environment!.features[CASTLE_FEATURE_ID],
      ground = vectorTerrain(urban).heightAt,
      ring = castle.boundary.outer,
      centre: [number, number] = [
        ring.reduce((n, p) => n + p[0], 0) / ring.length,
        ring.reduce((n, p) => n + p[1], 0) / ring.length
      ];
    expect(urban.generation!.settings.castle?.placement).not.toBe("detached");
    expect(pathIsClosed(urban.paths[`${CASTLE_FEATURE_ID}:curtain`])).toBe(false);
    expect(ground(centre)).toBeGreaterThan(ground(urban.site!.center) + 5);
    expect(urban.urban!.report.unplacedPopulation).toBe(0);
  });
  it("makes a fort of a small castle town with no wall: its castle, camp and huts house everyone (burg-group plan G2)", () => {
    const seed = "c0-0",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(300),
        historicalPeriod: "highMedieval" as const
      };
    settings.config = withPortTargets({
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
    });
    const wall = vectorWallChoice(settings, seed, "highMedieval");
    // Its garrison is every person in the fort with zero default support huts before its gate (design doc 1 §6.1).
    expect(wall).toMatchObject({
      wall: "none",
      settlement: "fort",
      settlementGroup: "fort",
      castle: { position: "central", garrison: 300 }
    });
    // An FMG fort is read from its burg group, its citadel flag or not; a larger walled town is no fort.
    expect(vectorFortChoice({ ...settings, descriptor: { burg: { group: "fort", citadel: false } } as never })).toBe(
      true
    );
    expect(
      vectorFortChoice({
        ...settings,
        config: { ...settings.config, features: { ...settings.config.features, walls: true } }
      })
    ).toBe(false);
    const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      fort = dispatchVectorGeneration(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
        kind: "city",
        settings: { ...DEFAULT_VECTOR_GENERATION, seed, ...wall },
        urban: { ...DEFAULT_VECTOR_URBAN, population: 300, lotOccupancy: 1 }
      }).document,
      report = fort.urban!.report;
    expect(fort.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();
    // No town round the castle: its huts are the only houses, and no one is left without a place.
    expect(fort.urban!.algorithm).toBe("vector-urban-compound-v1");
    expect(report.housingBuildings).toBeLessThanOrEqual(4);
    expect(report.unplacedPopulation).toBe(0);
  });
  it("keeps a bastioned citadel off the inside of a town (castle overhaul C3)", () => {
    const doc = { context: { historicalPeriod: "ageOfExploration" } } as never,
      castle = { position: "auto", size: "auto" } as const;
    // On the town's wall line, or as a fort of its own, its bastions face the field.
    expect(vectorCastleProfile(doc, { castle }, true)).toMatchObject({
      profile: { style: "bastion-citadel" },
      replaced: false
    });
    expect(vectorCastleProfile(doc, { castle, settlement: "fort" }, false).profile.style).toBe("bastion-citadel");
    // Inside the town it would be its innermost line alone that met the guns: a late medieval castle, even if chosen.
    expect(vectorCastleProfile(doc, { castle }, false)).toMatchObject({
      profile: { style: "concentric" },
      replaced: true
    });
    expect(vectorCastleProfile(doc, { castle: { ...castle, style: "bastion-citadel" } }, false).profile.style).toBe(
      "concentric"
    );
    // An older castle keeps its own style wherever it stands.
    expect(
      vectorCastleProfile({ context: { historicalPeriod: "highMedieval" } } as never, { castle }, false).profile.style
    ).toBe("norman-keep");
  });
  it("hands the 3D view the castle as the castle kit's parts in place of its curtain's massing (castle overhaul C6)", () => {
    const { urban } = city("k2"),
      data = vectorRenderData(urban);
    expect(data.castle?.input.walls.length).toBeGreaterThan(0);
    // One gate to the town, besides the postern of a castle on the town wall.
    expect(data.castle?.input.gates.filter(g => !g.postern)).toHaveLength(1);
    expect(data.castle?.input.buildings.length).toBeGreaterThan(0);
    // On the town wall the castle draws its whole curtain, and the town wall's stretch along its field side (with its
    // towers) gives way in 3D: one wall there, the castle's.
    expect(data.castle?.input.walls[0].closed).toBe(true);
    const curtainRing = data.castle!.input.walls[0].line.map(([x, z]) => [x, -z] as [number, number]),
      distanceToCurtain = (p: [number, number]) =>
        Math.min(
          ...curtainRing.map((a, k) => {
            const b = curtainRing[(k + 1) % curtainRing.length],
              dx = b[0] - a[0],
              dy = b[1] - a[1],
              t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
            return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
          })
        ),
      townWall = data.structures!.find(s => s.owner === "auto-wall")!;
    // No stretch of the town wall runs along the castle's curtain line, while its ends embed into the curtain.
    let embeddedEnds = 0;
    for (const part of townWall.parts)
      if (part.centerline) {
        if (distanceToCurtain(part.centerline[0]) < 0.25) embeddedEnds++;
        if (distanceToCurtain(part.centerline[part.centerline.length - 1]) < 0.25) embeddedEnds++;
        for (let k = 1; k < part.centerline.length; k++) {
          const [a, b] = [part.centerline[k - 1], part.centerline[k]];
          expect(distanceToCurtain(a) < 0.25 && distanceToCurtain(b) < 0.25).toBe(false);
        }
      }
    expect(embeddedEnds).toBeGreaterThanOrEqual(2);
    // Its gate's forecourt stands on the castle's own ground, inside its precinct.
    const precinct = urban.environment!.features[CASTLE_FEATURE_ID].boundary.outer;
    for (const outwork of data.castle?.input.outworks ?? [])
      for (const [x, z] of outwork.outline) expect(pointInPolygon([x, -z], precinct)).toBe(true);
    // Open ground before the castle: no house stands within 12 m of its precinct (20 m of its curtain).
    const glacis = vectorCastleGlacis(urban);
    expect(glacis.length).toBeGreaterThan(0);
    for (const cell of Object.values(urban.fabric?.cells ?? {}))
      for (let i = 0; i < cellHouseCount(cell); i++) {
        const ring = cellHouseRing(cell, i),
          c: [number, number] = [
            ring.reduce((n, p) => n + p[0], 0) / ring.length,
            ring.reduce((n, p) => n + p[1], 0) / ring.length
          ];
        expect(glacis.some(g => pointInPolygon(c, g.outer) && !g.holes.some(h => pointInPolygon(c, h)))).toBe(false);
      }
    // The kit draws the castle's own curtain and gate; the town wall keeps its own massing.
    expect(data.structures?.some(s => s.owner === `${CASTLE_FEATURE_ID}:curtain`)).toBe(false);
    expect(data.structures?.some(s => s.owner === "auto-wall")).toBe(true);
  });
  it("builds a bastioned town's citadel into its trace, its bastions facing the field (castle overhaul, 2026-11-27)", () => {
    const seed = "c0-10",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(1000),
        historicalPeriod: "ageOfExploration" as const,
        wallShape: "bastioned" as const
      };
    settings.config = withPortTargets({
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, citadel: true }
    });
    const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      wall = vectorWallChoice(settings, seed, "ageOfExploration", frame.extentMeters),
      input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 });
    input.context.targetPopulation = 1000;
    expect(wall.wall).toBe("bastioned");
    const { document } = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }),
      curtain = document.paths[`${CASTLE_FEATURE_ID}:curtain`];
    // On the trace (its own curtain the town side only), so a bastioned citadel, not a medieval castle inside.
    expect(pathIsClosed(curtain)).toBe(false);
    expect(vectorCastleProfile(document, document.generation!.settings, true).profile.style).toBe("bastion-citadel");
    expect(document.generation!.diagnostics.some(d => d.code === "castle-bastion-inner")).toBe(false);
  });

  it("reads the castle's relationship to the town wall and restyles the open castle in place (P9h-1)", () => {
    // k2's castle stands on the town wall; asked to be an enclosure of its own it stands inside the town.
    const { urban } = city("k2", false, "highMedieval", {}, { relationship: "detached" }),
      curtain = urban.paths[`${CASTLE_FEATURE_ID}:curtain`],
      wall = samplePath(urban.paths["auto-wall"]).map(s => s.point);
    expect(urban.generation!.settings.castle!.relationship).toBe("detached");
    expect(pathIsClosed(curtain)).toBe(true);
    expect(urban.environment!.features[CASTLE_FEATURE_ID].boundary.outer.every(p => pointInPolygon(p, wall))).toBe(
      true
    );
    // A central castle has no wall line to stand on: asked to be on the town wall, it says so and keeps its castle.
    const central = city("k2", false, "highMedieval", {}, { relationship: "integrated", position: "central" }).urban;
    expect(central.generation!.diagnostics.map(d => d.code)).toContain("castle-integration-unavailable");
    expect(central.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();

    // The castle on the wall, restyled as a motte-and-bailey and back: the precinct, curtain and gate stay; the works,
    // the motte and its ditch are laid again, and the 3D view follows the style.
    const base = city("k2").urban,
      motte = restyleVectorCastle(base, "motte-bailey")!,
      back = restyleVectorCastle(motte, "auto")!,
      geometry = (d: typeof base) =>
        JSON.stringify([
          d.environment!.features[CASTLE_FEATURE_ID].boundary,
          d.paths[`${CASTLE_FEATURE_ID}:curtain`],
          d.connections.gates,
          d.fabric
        ]);
    expect(motte.generation!.settings.castle!.style).toBe("motte-bailey");
    expect(geometry(motte)).toBe(geometry(base));
    expect(motte.environment!.relief!.earthworks.some(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID)).toBe(
      true
    );
    expect(vectorCastleAssembly(motte)!.input).not.toEqual(vectorCastleAssembly(base)!.input);
    expect(back.generation!.settings.castle!.style).toBeUndefined();
    // The pieces are laid again from the restyled plan: equal to the last micrometre, not to the last bit
    // (aaaaeb076 moved the castle to where the rounding differs).
    const rounded = (value: unknown) =>
      JSON.parse(JSON.stringify(value, (_, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v)));
    expect(rounded(back.environment!.features[CASTLE_FEATURE_ID].pieces)).toEqual(
      rounded(base.environment!.features[CASTLE_FEATURE_ID].pieces)
    );
    expect(back.environment!.relief).toEqual(base.environment!.relief);
    expect(vectorCastleAssembly(back)!.input).toEqual(vectorCastleAssembly(base)!.input);
  });

  it("seats the motte at the bailey's edge with joined ditches and a bridge; lays the form and the ground (P9h-2)", () => {
    // The motte stands on the curtain, away from the gate; the bailey's ditch ends at the motte's own, a figure of
    // eight; the bailey's palisade ends there too, and a timber bridge climbs to the summit.
    const motte = city("k2", false, "earlyMedieval").urban,
      works = motte.environment!.relief!.earthworks,
      mound = works.find(w => w.kind === "mound");
    if (mound?.kind !== "mound") throw new Error("no motte");
    const ring = motte.environment!.features[CASTLE_FEATURE_ID].boundary.outer,
      edge = Math.min(
        ...ring.map((a, i) => {
          const b = ring[(i + 1) % ring.length],
            dx = b[0] - a[0],
            dy = b[1] - a[1],
            t = Math.max(
              0,
              Math.min(1, ((mound.center[0] - a[0]) * dx + (mound.center[1] - a[1]) * dy) / (dx * dx + dy * dy))
            );
          return Math.hypot(mound.center[0] - a[0] - dx * t, mound.center[1] - a[1] - dy * t);
        })
      );
    expect(edge).toBeLessThan(mound.baseRadiusMeters);
    const ends = works
      .filter(w => w.kind === "ditch" && w.id.includes("bailey-ditch"))
      .flatMap(w => (w.kind === "ditch" ? [w.line[0], w.line.at(-1)!] : []))
      .map(p => Math.hypot(p[0] - mound.center[0], p[1] - mound.center[1]));
    expect(ends.some(d => d < mound.baseRadiusMeters + 3 + 2.5)).toBe(true);
    const kit = vectorCastleAssembly(motte)!.input;
    expect(kit.walls[0].closed).toBe(false);
    expect(kit.bridges?.length).toBe(1);
    expect(kit.bridges![0].toMeters).toBeGreaterThan(3);
    expect(validateVectorDocument(motte)).toEqual([]);

    // A classic castle's form: its keep, or a range round its court.
    const keep = city("k2", false, "highMedieval", {}, { style: "classic", form: "keep-bailey" }).urban,
      range = city("k2", false, "highMedieval", {}, { style: "classic", form: "courtyard" }).urban;
    expect(vectorCastleAssembly(keep)!.input.buildings.map(b => b.kind)).toContain("keep");
    expect(vectorCastleAssembly(range)!.input.buildings.map(b => b.kind)).toEqual(
      expect.arrayContaining(["residence", "hall"])
    );
    expect(vectorCastleAssembly(range)!.input.buildings.map(b => b.kind)).not.toContain("keep");

    // The ground: a cliff-edged platform 12 m over a level site, its court on it, its road up an earth ramp.
    const cliff = city("k2", false, "highMedieval", {}, { ground: "cliff" }).urban,
      platform = cliff.environment!.relief!.earthworks.find(w => w.kind === "platform"),
      assembly = vectorCastleAssembly(cliff)!,
      ground = vectorTerrain(cliff).heightAt,
      castle = cliff.environment!.features[CASTLE_FEATURE_ID],
      centre = castle.boundary.outer.reduce(
        (c, p) => [c[0] + p[0] / castle.boundary.outer.length, c[1] + p[1] / castle.boundary.outer.length],
        [0, 0]
      ) as [number, number];
    expect(platform?.kind === "platform" && platform.levelMeters).toBeCloseTo(12, 5);
    expect(ground(centre)).toBeCloseTo(12, 5);
    expect(assembly.baseMeters).toBeCloseTo(12, 5);
    expect(assembly.terrace).toBeDefined();
    const approach = samplePath(cliff.paths[`${CASTLE_FEATURE_ID}:approach`]).map(q => q.point),
      climb = approach.map(ground);
    // The ramp falls along the road, never a cliff under it.
    for (let i = 1; i < approach.length; i++)
      expect(Math.abs(climb[i] - climb[i - 1])).toBeLessThan(
        Math.hypot(approach[i][0] - approach[i - 1][0], approach[i][1] - approach[i - 1][1]) * 0.5 + 0.05
      );
    expect(validateVectorDocument(cliff)).toEqual([]);
  });

  it("caps castle court cut depth on steep relief and aligns the barbican with the approach's initial leg", () => {
    const { urban } = city("steep-dome", true, "lateMedieval", { relief: { preset: "dome", scale: 2 } }, {});
    const assembly = vectorCastleAssembly(urban);
    expect(assembly).toBeDefined();
    const site = urban.environment!.features[CASTLE_FEATURE_ID].boundary.outer;
    const range = vectorTerrain(urban).groundRange(site);
    // Even on steep slopes, the court never cuts deep enough to sink the curtain below the uphill ground.
    expect(range.high - assembly!.baseMeters).toBeLessThanOrEqual(1.25);

    const approach = urban.paths[`${CASTLE_FEATURE_ID}:approach`];
    const outwork = assembly!.input.outworks?.[0];
    if (approach?.source.kind === "curve" && approach.source.segments.length > 0 && outwork) {
      const seg0 = approach.source.segments[0];
      const legLen = Math.hypot(seg0.to[0] - seg0.from[0], seg0.to[1] - seg0.from[1]);
      const legDir: [number, number] = [(seg0.to[0] - seg0.from[0]) / legLen, -(seg0.to[1] - seg0.from[1]) / legLen];
      const [p0, p1] = outwork.passages;
      const outLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const outDir: [number, number] = [(p1[0] - p0[0]) / outLen, (p1[1] - p0[1]) / outLen];
      // Barbican passage axis aligns with the approach's initial straight leg and ends before it turns.
      expect(legDir[0] * outDir[0] + legDir[1] * outDir[1]).toBeGreaterThan(0.99);
      expect(outLen).toBeLessThanOrEqual(legLen + 1e-6);
    }
  });

  it("avoids stacking a watchtower on top of the motte keep in early medieval castles", () => {
    const { urban } = city("audit-city-01", false, "earlyMedieval");
    const castle = urban.environment!.features[CASTLE_FEATURE_ID];
    expect(castle).toBeDefined();
    const structures = castle.pieces.filter(p => p.role === "structure");
    expect(structures.length).toBeGreaterThan(0);
    for (let i = 0; i < structures.length; i++) {
      const ci = polygonCentroid(structures[i].polygon.outer);
      for (let j = i + 1; j < structures.length; j++) {
        const cj = polygonCentroid(structures[j].polygon.outer);
        expect(Math.hypot(ci[0] - cj[0], ci[1] - cj[1])).toBeGreaterThanOrEqual(1.5);
      }
    }
    const data = vectorRenderData(urban);
    expect(data.castle!.input.buildings.some(b => b.kind === "timber-keep")).toBe(true);
  });

  it("keeps approach roads out of an integrated castle's curtain enclosure", () => {
    const seed = "integrated-no-road",
      settings = {
        ...defaultGenerationSettings(),
        historicalPeriod: "highMedieval" as const,
        wallShape: "organic" as const,
        population: defaultPopulationSettings(3000)
      };
    settings.config = {
      ...settings.config,
      coast: "none" as const,
      rivers: [],
      features: { ...settings.config.features, walls: true, citadel: true, plaza: true, temple: true }
    };
    const wall = vectorWallChoice(settings, seed, "highMedieval");
    const doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
      ...DEFAULT_VECTOR_GENERATION,
      seed,
      ...wall,
      castle: { position: "auto", size: "small", placementMode: "inner-wall" }
    }).document;
    const castle = doc.environment!.features[CASTLE_FEATURE_ID];
    const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
    expect(castle).toBeDefined();
    expect(pathIsClosed(curtain)).toBe(false);
    const fullCurtain = {
      outer: offsetRing(
        castle.boundary.outer,
        -castleCurtainInset(doc, doc.generation!.settings, true, castle.boundary.outer)
      ),
      holes: []
    };
    const otherRoads = Object.values(doc.paths).filter(
      p => p.role === "road" && !p.id.startsWith(`${CASTLE_FEATURE_ID}:`)
    );
    expect(otherRoads.length).toBeGreaterThan(0);
    for (const road of otherRoads) {
      expect(regionsOverlap([pathSurface(road)], [fullCurtain], 1e-5)).toBe(false);
    }
  });

  it("prefers uphill ground over downhill slopes for castle siting", () => {
    const slope = ([x]: [number, number]) => x * 0.1;
    const squareAt = (cx: number): [number, number][] => [
      [cx - 20, -20],
      [cx + 20, -20],
      [cx + 20, 20],
      [cx - 20, 20]
    ];
    expect(siteScore(squareAt(80), 40, slope, false, 0)).toBeGreaterThan(siteScore(squareAt(-80), 40, slope, false, 0));
    expect(siteScore(squareAt(80), 40, slope, true, 0)).toBeGreaterThan(siteScore(squareAt(-80), 40, slope, true, 0));

    const seed = "slope-uphill-inner",
      settings = {
        ...defaultGenerationSettings(),
        historicalPeriod: "highMedieval" as const,
        wallShape: "organic" as const,
        elevationPreset: "slope" as const,
        elevationRelief: 1,
        population: defaultPopulationSettings(3500)
      };
    settings.config = {
      ...settings.config,
      coast: "none" as const,
      rivers: [],
      features: { ...settings.config.features, walls: true, citadel: true, plaza: true, temple: true }
    };
    const wall = vectorWallChoice(settings, seed, "highMedieval");
    const doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
      ...DEFAULT_VECTOR_GENERATION,
      seed,
      ...wall,
      castle: { position: "auto", size: "small", placementMode: "inner-wall" }
    }).document;
    const castle = doc.environment!.features[CASTLE_FEATURE_ID];
    const ground = vectorTerrain(doc).heightAt;
    expect(ground(polygonCentroid(castle.boundary.outer))).toBeGreaterThanOrEqual(ground(doc.site!.center));
  });
});
