/**
 * A fort's castle laid on natural ground (docs/plan/ce-meshless-natural-fort-terrain.md §3, §5): its site is found on
 * the finished ground, its curtain follows the ground, and its road runs down the way that was found to it.
 */
import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import {
  CASTLE_FEATURE_ID,
  CASTLE_SITE_ID,
  castleSizeArea,
  laidCastleSiteTerrain,
  precinctAroundCurtain,
  raiseVectorCastle,
  vectorCastleProfile
} from "./castle";
import { compatibleFortApproachMode, resolveFortApproachMode } from "./fortApproach";
import { fortTargetCurtainArea } from "./fortCurtain";
import { generationFingerprint } from "./generationFingerprint";
import { findNaturalFortSite, type NaturalFortSite } from "./naturalFortSite";

export const FORT_WAY_ID = "auto-road:fort-way";
/** A bastioned trace has a bastion on every corner: few of them, far apart. */
const BASTIONED_CORNERS = 6;
/** The castle's own approach runs down to where the way has come this much of its fall; the road goes on from there. */
const FOOT_FALL_SHARE = 0.85;
const FOOT_MIN_METERS = 80;
const ROAD_MIN_METERS = 40;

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
  rough = false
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
      extentMeters: doc.frame.extentMeters,
      areaM2,
      precinctMeters: meters,
      lowland,
      ...(bastioned ? { maxCorners: BASTIONED_CORNERS } : {})
    },
    rough
  );
}

/** Where the castle's approach hands over to the road, as a point of the way. */
function wayFoot(way: readonly Point[], heightAt: (p: Point) => number): number {
  const walked = [0];
  for (let i = 1; i < way.length; i++)
    walked.push(walked[i - 1] + Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]));
  const top = heightAt(way[0]),
    fall = top - Math.min(...way.map(heightAt)),
    fits = (i: number) => walked[i] >= FOOT_MIN_METERS && walked.at(-1)! - walked[i] >= ROAD_MIN_METERS,
    foot = way.findIndex((p, i) => fits(i) && top - heightAt(p) >= fall * FOOT_FALL_SHARE);
  if (foot > 0) return foot;
  const last = way.findLastIndex((_, i) => fits(i));
  return last > 0 ? last : Math.max(1, way.length - 2);
}

/**
 * The castle built on `site`, with its road and the record of its generation; undefined where it cannot be built.
 * `fallback` says why the site is not one the land was asked for.
 */
export function buildNaturalFort(
  input: VectorCityDocument,
  settings: VectorGenerationSettings,
  site: NaturalFortSite,
  options: { lowland: boolean; population: number; fallback?: string }
): VectorCityDocument | undefined {
  let doc = structuredClone(input);
  const grounded = groundedSettings(settings, options.lowland),
    castle = grounded.castle!,
    { precinct } = precinctAroundCurtain(doc, grounded, site.ring);
  if (!precinct) return undefined;
  const diagnostics: VectorGeneration["diagnostics"] = [],
    before = new Set(Object.keys(doc.paths)),
    foot = wayFoot(site.way, vectorTerrain(doc).heightAt),
    course = { ring: site.ring, gate: site.gate, way: site.way.slice(0, foot + 1) };
  if (options.fallback)
    diagnostics.push({
      code: "fort-terrain-fallback",
      entityId: CASTLE_FEATURE_ID,
      severity: "warning",
      reason: options.fallback
    });
  if (settings.castle!.moat && !castle.moat)
    diagnostics.push({ code: "castle-moat-on-slope", entityId: CASTLE_FEATURE_ID, severity: "warning" });
  doc.paths[FORT_WAY_ID] = {
    id: FORT_WAY_ID,
    revision: 0,
    role: "road",
    origin: "automatic",
    editPolicy: "editable",
    source: curveSource(site.way.slice(foot), "polyline", false),
    width: { leftMeters: settings.roadWidthMeters / 2, rightMeters: settings.roadWidthMeters / 2, stations: [] }
  };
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
    mode = drawn && compatibleFortApproachMode(terrain, drawn, hasMoat);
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
  doc.context.targetPopulation = options.population;
  doc.context.settlementGroup = "fort";
  const owned = Object.values(doc.paths).filter(p => !before.has(p.id));
  doc.revision++;
  doc.generation = {
    algorithm: "vector-skeleton-v1",
    sourceRevision: doc.site!.revision,
    settings: structuredClone(laid),
    pathRevisions: Object.fromEntries(owned.map(p => [p.id, p.revision])),
    connectionFingerprint: generationFingerprint(doc, new Set(owned.map(p => p.id))),
    blocks: [],
    diagnostics,
    inputNodes: [],
    inputRevision: doc.revision
  };
  return doc;
}
