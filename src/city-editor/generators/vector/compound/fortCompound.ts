import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { vectorCastleQuarters, vectorFortFacilityLayout } from "@/city-editor/generators/vector/generation/castlePlan";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { createHeightmapGrid } from "@/city-editor/generators/vector/terrain/heightmapEngine";
import { extractThresholdPolygons } from "@/city-editor/generators/vector/terrain/heightmapHydrology";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrbanCompoundEntry } from "@/city-editor/types/vector/urban";
import type { VectorCompoundContext, VectorCompoundPlan } from "./pipeline";
import { campGround, campLand, placeInCamp } from "./siting";
import { compoundAsset, compoundSupportDistrict, placeSupportHuts } from "./supportHuts";

/** Floor a soldier sleeps on in his barracks (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 3). */
export const BARRACKS_M2_PER_SOLDIER = 12;
/** The camp's barrack (`citadel-barracks`, 18 × 8 m on two storeys) and a soldiers' tent (plan §5.2.1 (b), step 4). */
export const CAMP_BARRACKS_CAPACITY = 24;
export const CAMP_TENT_CAPACITY = 8;

/** The people a castle quarters: uses the fort interior facility layout when present, else quarters floor at 12 m²/soldier. */
export function vectorCastleCapacity(doc: VectorCityDocument): number | undefined {
  const fortLayout = vectorFortFacilityLayout(doc);
  if (fortLayout) return fortLayout.castleHoused;
  const quarters = vectorCastleQuarters(doc);
  return quarters && Math.floor((quarters.areaM2 * quarters.storeys) / BARRACKS_M2_PER_SOLDIER);
}

/** The camp's barrack (`compound-facility.barracks`, the castle kit's garrison range), its door in the middle of a long
 * side, clear of its neighbours by 3 m. */
const barracksAsset = () => compoundAsset("compound-facility.barracks", "Camp barracks", 18, 8, 9, 3, 2);
/** A soldiers' tent (`compound-facility.tent`). */
const TENT = compoundAsset("compound-facility.tent", "Soldiers' tent", 6, 4, 3, 1.5, 1.5);

/**
 * Compact fort domain enclosing only the castle precinct, any actually placed outer camp/support sites, and a minimal
 * foothill hub apron (redesign §4.1, §4.4 (4), §8 decision 2A).
 */
function fortCompactDomain(doc: VectorCityDocument, placementIds: readonly string[]): VectorPolygon[] | undefined {
  const castle = doc.environment?.features[CASTLE_FEATURE_ID],
    pieces: VectorPolygon[] = [];
  if (castle) pieces.push(castle.boundary);
  for (const id of placementIds) {
    const p = doc.placements[id];
    if (!p) continue;
    pieces.push(p.site);
    for (const r of p.building?.reserved ?? []) pieces.push(r);
    for (const f of p.building?.footprint ?? []) pieces.push(f);
  }
  if (!pieces.length) return undefined;
  // A fort on natural ground has no hub of its own: its road runs by.
  if (doc.site && !doc.generation?.ground) {
    const c = doc.site.center,
      apron: VectorPolygon = {
        outer: Array.from({ length: 24 }, (_, i): Point => {
          const a = (i / 24) * Math.PI * 2;
          return [c[0] + Math.cos(a) * 18, c[1] + Math.sin(a) * 18];
        }),
        holes: []
      },
      water = allVectorWater(doc),
      dryApron = water.length ? regionBoolean([apron], water, "difference") : [apron];
    pieces.push(...dryApron);
  }
  try {
    let merged: VectorPolygon[] = [pieces[0]];
    for (const poly of pieces.slice(1)) merged = regionBoolean(merged, [poly], "union");
    return merged.length ? merged : undefined;
  } catch {
    return undefined;
  }
}

/** The camp of a fort on natural ground lies along its roads, this near them and their meeting, on ground this easy;
 * the wider land is taken for those the first has no room for. */
const CAMP_LANDS = [
  { roadsideMeters: 70, reachMeters: 320, slope: 0.16 },
  { roadsideMeters: 120, reachMeters: 1000, slope: 0.22 }
] as const;
const CAMP_SHORE_METERS = 10;
const CAMP_GRID_METERS = 8;
/** Wood stands no nearer the camp than this. */
const CAMP_CLEARING_METERS = 6;

/** The land a natural fort's camp may take (docs/plan/ce-meshless-natural-fort-terrain.md §13): easy, dry roadside. */
function campLandByRoads(
  doc: VectorCityDocument,
  { roadsideMeters, reachMeters, slope: easy }: (typeof CAMP_LANDS)[number]
): VectorPolygon[] {
  const terrain = vectorTerrain(doc),
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    ends = approach ? samplePath(approach).map(s => s.point) : [],
    // The approach's foot, where the highways meet.
    hub: Point = ends.length ? ends.at(-1)! : doc.site!.center,
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => samplePath(p).map(s => s.point)),
    span = Math.min(doc.frame.extentMeters, 2 * reachMeters + 80),
    limit = (doc.frame.extentMeters - span) / 2,
    middle: Point = [Math.max(-limit, Math.min(limit, hub[0])), Math.max(-limit, Math.min(limit, hub[1]))],
    grid = createHeightmapGrid(middle, span, Math.round(span / CAMP_GRID_METERS) + 1),
    suits = new Float32Array(grid.columns * grid.rows),
    e = CAMP_GRID_METERS;
  for (let i = 0; i < suits.length; i++) {
    const p: Point = [
      grid.origin[0] + (i % grid.columns) * grid.spacingMeters,
      grid.origin[1] + Math.floor(i / grid.columns) * grid.spacingMeters
    ];
    if (Math.hypot(p[0] - hub[0], p[1] - hub[1]) > reachMeters) continue;
    if (!roads.some(r => r.some((b, k) => k > 0 && pointSegmentDistance(p, r[k - 1], b) < roadsideMeters))) continue;
    const slope =
      Math.hypot(
        terrain.heightAt([p[0] + e, p[1]]) - terrain.heightAt([p[0] - e, p[1]]),
        terrain.heightAt([p[0], p[1] + e]) - terrain.heightAt([p[0], p[1] - e])
      ) /
      (2 * e);
    if (slope > easy) continue;
    const r = CAMP_SHORE_METERS;
    if (
      (
        [
          [0, 0],
          [r, 0],
          [-r, 0],
          [0, r],
          [0, -r]
        ] as Point[]
      ).some(d => terrain.waterAt([p[0] + d[0], p[1] + d[1]]) !== null)
    )
      continue;
    suits[i] = 1;
  }
  const land = extractThresholdPolygons(grid, suits, 0.5, 600, 160, 1),
    castle = doc.environment?.features[CASTLE_FEATURE_ID]?.boundary;
  if (!castle) return land.length ? land : doc.site!.domain;
  return land.length ? regionBoolean(land, [castle], "union") : doc.site!.domain;
}

/** Opens the roadside to the camp: its land, the wood on it felled, about the meeting of the roads. */
function openCampLand(
  doc: VectorCityDocument,
  forest: NonNullable<VectorCityDocument["environment"]>["forest"],
  land: (typeof CAMP_LANDS)[number]
) {
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  doc.site!.domain = campLandByRoads(doc, land);
  if (approach) doc.site!.center = samplePath(approach).at(-1)!.point;
  if (forest?.regions.length)
    doc.environment!.forest = { ...forest, regions: regionBoolean(forest.regions, doc.site!.domain, "difference") };
}

/** The site as it stood, its wood felled only where the camp and its streets were laid. */
function closeCampLand(
  doc: VectorCityDocument,
  standing: { center: Point; forest?: NonNullable<VectorCityDocument["environment"]>["forest"] },
  placementIds: readonly string[],
  pathIds: readonly string[]
) {
  doc.site!.center = standing.center;
  const { forest } = standing;
  if (!forest) return;
  const felled = [
    ...placementIds.flatMap(id => (doc.placements[id] ? [doc.placements[id].site] : [])),
    ...pathIds.flatMap(id => (doc.paths[id] ? [pathSurface(doc.paths[id])] : []))
  ].map(site => {
    try {
      return { outer: offsetRing(site.outer, CAMP_CLEARING_METERS), holes: [] };
    } catch {
      return site;
    }
  });
  const regions = felled.length
    ? regionBoolean(forest.regions, felled, "difference").filter(r => regionArea(r) >= 450)
    : forest.regions;
  doc.environment!.forest = { ...forest, regions, areaM2: regions.reduce((n, r) => n + regionArea(r), 0) };
}

/**
 * A fort (plan §5.2.1): the skeleton's castle quarters what its buildings hold, a camp of barracks and tents beside the
 * roads houses the rest of the garrison, and a few huts stand before its gate. No street blocks, houses, plaza, parish
 * church or town facilities: those are never laid out. People neither the castle nor the camp could take stay unplaced
 * (`compound-capacity`).
 */
export function planVectorFort(doc: VectorCityDocument, context: VectorCompoundContext): VectorCompoundPlan {
  const castle = doc.environment?.features[CASTLE_FEATURE_ID],
    // The camp and the huts stand by the castle's gate, or by the meeting of the roads without a castle.
    gate: Point = castle?.entrance ?? doc.site!.center,
    entries: VectorUrbanCompoundEntry[] = [],
    reasons: string[] = [];
  let left = context.coreTargetPopulation;
  // Step 3: the castle quarters what its laid-out barracks, ranges and halls hold.
  const capacity = castle ? (vectorCastleCapacity(doc) ?? 0) : 0;
  if (castle) {
    const housed = Math.min(left, capacity);
    entries.push({ id: CASTLE_FEATURE_ID, role: "castle", capacity, housed });
    left -= housed;
  } else reasons.push("fort-castle-unplaced");
  // Step 4: the camp, a barrack for every two dozen and a tent for the last few; camp streets are laid into the land
  // beside the roads while it wants more frontage than the roads give.
  const placementIds: string[] = [],
    standing = { center: doc.site!.center, forest: doc.environment?.forest };
  let pathIds: string[] = [];
  let huts: string[] = [];
  if (left > 0 || context.supportDwellings > 0) {
    const natural = !!doc.generation?.ground;
    if (natural) openCampLand(doc, standing.forest, CAMP_LANDS[0]);
    const barracks = barracksAsset(),
      ground = campGround(doc, gate);
    pathIds = ground.streets;
    let wider = natural;
    for (let n = 0; left > 0; n++) {
      const placed = placeInCamp(doc, context.settings, ground, [
        ...(left > CAMP_TENT_CAPACITY ? [{ id: `compound:camp:barracks:${n}`, asset: barracks }] : []),
        { id: `compound:camp:tent:${n}`, asset: TENT }
      ]);
      if (!placed) {
        if (!wider) break;
        wider = false;
        openCampLand(doc, standing.forest, CAMP_LANDS[1]);
        ground.land = campLand(doc, gate);
        continue;
      }
      const room = placed.id.includes(":barracks:") ? CAMP_BARRACKS_CAPACITY : CAMP_TENT_CAPACITY,
        housed = Math.min(left, room);
      entries.push({ id: placed.id, role: "camp", capacity: room, housed });
      placementIds.push(placed.id);
      left -= housed;
    }
    // The support huts before the gate (default 0 for forts unless requested, plan §6.1 / §8 (1)).
    huts = placeSupportHuts(doc, context.settings, context.supportDwellings, gate, ground.land);
  }
  if (left > 0) reasons.push("compound-camp-room");
  const allPlaced = [...placementIds, ...huts];
  if (doc.generation?.ground) closeCampLand(doc, standing, allPlaced, pathIds);
  const compactDomain = fortCompactDomain(doc, allPlaced);
  return {
    placementIds: allPlaced,
    pathIds,
    entries,
    districts: [compoundSupportDistrict(doc, compactDomain)],
    ...(compactDomain ? { domain: compactDomain } : {}),
    reasons
  };
}
