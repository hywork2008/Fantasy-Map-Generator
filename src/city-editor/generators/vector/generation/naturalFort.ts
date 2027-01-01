/**
 * A fort's castle laid on natural ground (docs/plan/ce-meshless-natural-fort-terrain.md §3, §5): its site is found on
 * the finished ground, its curtain follows the ground, and its road runs down the way that was found to it.
 */
import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { raiseVectorCastle } from "./castle";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "./castleIds";
import { laidCastleSiteTerrain, precinctAroundCurtain } from "./castleLandform";
import { CASTLE_CURTAIN_INSET_METERS, castleSizeArea, vectorCastleProfile } from "./castleProfile";
import { compatibleFortApproachMode, resolveFortApproachMode } from "./fortApproach";
import { fortTargetCurtainArea } from "./fortCurtain";
import { readFortLand } from "./fortLand";
import { bridgeRoad, layFortRoads, riverCrossings, unfolded } from "./fortRoads";
import { generationFingerprint } from "./generationFingerprint";
import { hillCastleEarthworks, hillCastlePrecinct } from "./hillCastlePlan";
import { findHillCastleSite, type HillCastleSite } from "./hillCastleSite";
import { hillCastleInStone } from "./hillCastleWorks";
import { findNaturalFortSite, type NaturalFortSite } from "./naturalFortSite";
import type { PlannedSiteBridge } from "./syntheticCrossings";

/** Where an FMG burg's road leaves the map. */
export interface FortExit {
  id: string;
  point: Point;
}

export const FORT_WAY_ID = "auto-road:fort-way";
/** A bastioned trace has a bastion on every corner: few of them, far apart. */
const BASTIONED_CORNERS = 6;

/** The castle as asked, with what natural ground has no use for left out: a raised floor, a landform of its own. */
function groundedSettings(settings: VectorGenerationSettings, lowland: boolean): VectorGenerationSettings {
  const { ground: _ground, groundRiseMeters: _rise, siteTerrain: _site, moat, ...castle } = settings.castle!;
  // Water lies level: a wet moat is dug on flat land alone.
  return { ...settings, castle: { ...castle, footing: "ground", ...(moat && lowland ? { moat: true } : {}) } };
}

/** The best site for the castle of `settings` on the document's ground (`findNaturalFortSite`). */
export function siteNaturalFort(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  lowland: boolean,
  options: { rough?: boolean; redrawn?: boolean; exits?: readonly FortExit[] } = {}
): NaturalFortSite | undefined {
  const grounded = groundedSettings(settings, lowland),
    castle = grounded.castle!,
    terrain = vectorTerrain(doc),
    areaM2 =
      castle.size !== "auto"
        ? (Math.sqrt(castleSizeArea(castle.size)) - 16) ** 2
        : fortTargetCurtainArea(castle.garrison ?? 100),
    side = Math.sqrt(areaM2),
    { meters } = precinctAroundCurtain(doc, grounded, [
      [0, 0],
      [side, 0],
      [side, side],
      [0, side]
    ]),
    bastioned = vectorCastleProfile(doc, grounded, false).profile.style === "bastion-citadel";
  return findNaturalFortSite(
    {
      heightAt: terrain.heightAt,
      wetAt: p => terrain.waterAt(p) !== null,
      waterPolygons: allVectorWater(doc),
      extentMeters: doc.frame.extentMeters,
      areaM2,
      precinctMeters: meters,
      lowland,
      ...(options.redrawn ? { redrawn: true } : {}),
      ...(options.exits?.length ? { exits: options.exits.map(e => e.point), crossings: riverCrossings(doc) } : {}),
      ...(bastioned ? { maxCorners: BASTIONED_CORNERS } : {})
    },
    options.rough
  );
}

export const isJapaneseCastle = (doc: VectorCityDocument, settings: VectorGenerationSettings) =>
  vectorCastleProfile(doc, settings, false).profile.style === "japanese-shiro";

/** The floor a hill castle wants on its wards: for its garrison, or by the size asked for (§3: 2,200 to 15,600 m²). */
const HILL_FLOOR_M2 = { small: 2600, standard: 5200, large: 9500 } as const;
const HILL_FLOOR_PER_HEAD_M2 = 14;

/**
 * A ridge for a Japanese hill castle (docs/plan/ce-meshless-japanese-hill-castles.md §4), where the
 * land has a height for one; undefined where not.
 */
export function siteHillCastle(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  exits?: readonly FortExit[]
): HillCastleSite | undefined {
  const castle = settings.castle!,
    terrain = vectorTerrain(doc),
    areaM2 =
      castle.size !== "auto"
        ? HILL_FLOOR_M2[castle.size]
        : Math.max(
            HILL_FLOOR_M2.small,
            Math.min(HILL_FLOOR_M2.large, 1800 + HILL_FLOOR_PER_HEAD_M2 * (castle.garrison ?? 100))
          );
  return findHillCastleSite(
    {
      heightAt: terrain.heightAt,
      wetAt: p => terrain.waterAt(p) !== null,
      waterPolygons: allVectorWater(doc),
      extentMeters: doc.frame.extentMeters,
      areaM2,
      precinctMeters: CASTLE_CURTAIN_INSET_METERS,
      ...(exits?.length ? { exits: exits.map(e => e.point), crossings: riverCrossings(doc) } : {})
    },
    { seed: settings.seed, areaM2, stone: hillCastleInStone(doc.context.historicalPeriod) }
  );
}

/**
 * The castle built on `site`, with its road and the record of its generation; undefined where it cannot be built.
 * `fallback` says why the site is not one the land was asked for.
 */
export function buildNaturalFort(
  input: VectorCityDocument,
  settings: VectorGenerationSettings,
  site: NaturalFortSite | HillCastleSite,
  options: { lowland: boolean; population: number; fallback?: string; exits?: readonly FortExit[] }
): VectorCityDocument | undefined {
  let doc = structuredClone(input);
  const hill = "hill" in site ? site.hill : undefined,
    onGround = groundedSettings(settings, options.lowland),
    grounded: VectorGenerationSettings = hill
      ? { ...onGround, castle: { ...onGround.castle!, footing: "ridge" } }
      : onGround,
    castle = grounded.castle!,
    precinct = hill
      ? hillCastlePrecinct(site.ring, CASTLE_CURTAIN_INSET_METERS)
      : precinctAroundCurtain(doc, grounded, site.ring).precinct;
  if (!precinct) return undefined;
  if (hill)
    doc.environment!.relief!.earthworks.push(
      ...hillCastleEarthworks(hill, vectorTerrain(doc).heightAt, hillCastleInStone(doc.context.historicalPeriod))
    );
  const diagnostics: VectorGeneration["diagnostics"] = [],
    before = new Set(Object.keys(doc.paths)),
    terrainNow = vectorTerrain(doc),
    land = readFortLand(
      terrainNow.heightAt,
      p => terrainNow.waterAt(p) !== null,
      doc.frame.extentMeters,
      allVectorWater(doc)
    ),
    course = { ring: site.ring, gate: site.gate, way: site.approach },
    // The FMG road the way leaves the map by, or a road of the fort's own.
    end = site.road.at(-1)!,
    exits = [...(options.exits ?? [])].sort(
      (a, b) =>
        Math.hypot(a.point[0] - end[0], a.point[1] - end[1]) - Math.hypot(b.point[0] - end[0], b.point[1] - end[1])
    ),
    firstId = exits[0]?.id ?? FORT_WAY_ID,
    bridges: PlannedSiteBridge[] = [];
  if (options.fallback)
    diagnostics.push({
      code: "fort-terrain-fallback",
      entityId: CASTLE_FEATURE_ID,
      severity: "warning",
      reason: options.fallback
    });
  // A hill castle's ditches are dry by nature.
  if (settings.castle!.moat && !castle.moat && !hill)
    diagnostics.push({ code: "castle-moat-on-slope", entityId: CASTLE_FEATURE_ID, severity: "warning" });
  const road = unfolded(firstId, site.road, settings.roadWidthMeters);
  if (!road) return undefined;
  doc.paths[firstId] = road;
  bridgeRoad(doc, firstId, site.crossings, bridges);
  // The fort's land is its precinct: a site without land is no valid one to build on.
  doc.site = { ...doc.site!, domain: [{ outer: precinct, holes: [] }] };
  rebuildRoadGraph(doc);
  doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", outer: precinct, holes: [] };
  // The gate stands on the easy side: its approach is one for a low hill, unless another was asked for.
  const terrain = laidCastleSiteTerrain(doc, grounded),
    hasMoat = !!castle.moat,
    isMotte = vectorCastleProfile(doc, grounded, false).profile.style === "motte-bailey",
    asked = !!castle.approachMode && castle.approachMode !== "auto",
    drawn = resolveFortApproachMode({
      explicit: castle.approachMode,
      terrain: asked ? terrain : "low-hill",
      isFort: true,
      isMotte,
      hasMoat,
      seed: settings.seed
    }),
    // A hill castle's defence before its gate is the climb itself: no works unless asked for.
    mode = drawn && (asked || !hill) ? compatibleFortApproachMode(terrain, drawn, hasMoat) : undefined;
  let laid: VectorGenerationSettings = { ...grounded, castle: { ...castle, resolvedApproach: mode ?? "none" } };
  doc = raiseVectorCastle(
    doc,
    laid,
    diagnostics,
    resolved => {
      laid = { ...laid, castle: { ...laid.castle!, resolvedApproach: resolved } };
    },
    course
  );
  if (!doc.environment?.features[CASTLE_FEATURE_ID]) return undefined;
  const roads = layFortRoads(doc, {
    land,
    firstId,
    ...(exits.length ? { exits: exits.slice(1) } : {}),
    crossings: options.exits?.length ? riverCrossings(doc) : [],
    bridges,
    roadWidthMeters: settings.roadWidthMeters,
    precinct
  });
  for (const id of roads.missing)
    diagnostics.push({ code: "approach-bearing-unavailable", entityId: id, severity: "warning" });
  if (!roads.easy) diagnostics.push({ code: "fort-road-steep", entityId: firstId, severity: "warning" });
  doc.context.targetPopulation = options.population;
  doc.context.settlementGroup = "fort";
  return recorded(doc, laid, diagnostics, before);
}

/** The record of a fort's generation, as every skeleton has one. */
function recorded(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  diagnostics: VectorGeneration["diagnostics"],
  before: ReadonlySet<string>
): VectorCityDocument {
  const owned = Object.values(doc.paths).filter(p => !before.has(p.id));
  doc.revision++;
  doc.generation = {
    algorithm: "vector-skeleton-v1",
    sourceRevision: doc.site!.revision,
    settings: structuredClone(settings),
    pathRevisions: Object.fromEntries(owned.map(p => [p.id, p.revision])),
    connectionFingerprint: generationFingerprint(doc, new Set(owned.map(p => p.id))),
    blocks: [],
    diagnostics,
    inputNodes: [],
    inputRevision: doc.revision
  };
  return doc;
}

/** The land of a fort no castle could be built on, which says so. */
export function recordWithoutCastle(
  input: VectorCityDocument,
  settings: VectorGenerationSettings,
  population: number
): VectorCityDocument {
  const doc = structuredClone(input);
  doc.site = {
    ...doc.site!,
    domain: [
      {
        outer: Array.from({ length: 24 }, (_, i): Point => {
          const a = (i / 24) * Math.PI * 2;
          return [Math.cos(a) * 60, Math.sin(a) * 60];
        }),
        holes: []
      }
    ]
  };
  doc.context.targetPopulation = population;
  doc.context.settlementGroup = "fort";
  return recorded(
    doc,
    settings,
    [{ code: "castle-unplaced", entityId: CASTLE_FEATURE_ID, severity: "warning" }],
    new Set(Object.keys(doc.paths))
  );
}
