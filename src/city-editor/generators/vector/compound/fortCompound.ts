import { placementFootprint, placementHeight } from "@/buildings/placementModels";
import { bvFacilityAsset } from "@/city-editor/generators/bvFacilityAsset";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import {
  CASTLE_FEATURE_ID,
  vectorCastleGlacis,
  vectorCastleQuarters
} from "@/city-editor/generators/vector/generation/castle";
import { deriveVectorBlocks, joinVectorGenerationAnchors } from "@/city-editor/generators/vector/generation/pipeline";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/generation/urbanPacking";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { LandmarkAsset } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { VectorUrbanCompoundEntry } from "@/city-editor/types/vector/urban";
import type { VectorCompoundContext, VectorCompoundPlan } from "./pipeline";
import { compoundAsset, compoundSupportDistrict, placeCompoundBuilding, placeSupportHuts } from "./supportHuts";

/** Floor a soldier sleeps on in his barracks (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 3). */
export const BARRACKS_M2_PER_SOLDIER = 12;
/** The camp's barrack (`citadel-barracks`, 18 × 8 m on two storeys) and a soldiers' tent (plan §5.2.1 (b), step 4). */
export const CAMP_BARRACKS_CAPACITY = 24;
export const CAMP_TENT_CAPACITY = 8;
/** The camp's barrack model, the castle kit's garrison range as MV shows it (`46-citadel-and-lodgingModels.ts`). */
const BARRACKS_MODEL_ID = "citadel-barracks";

/** The people a castle quarters (plan §5.2.1 (b), step 3): its quarters' floor at 12 m² a soldier. */
export function vectorCastleCapacity(doc: VectorCityDocument): number | undefined {
  const quarters = vectorCastleQuarters(doc);
  return quarters && Math.floor((quarters.areaM2 * quarters.storeys) / BARRACKS_M2_PER_SOLDIER);
}

/** The camp's barrack on its own envelope, its door in the middle of a long side, clear of its neighbours by 3 m. The
 * MV garrison range is not in CE's placement catalogue yet (plan G5): until it is, the barrack is its 18 × 8 m massing. */
function barracksAsset(): LandmarkAsset {
  const footprint = placementFootprint(BARRACKS_MODEL_ID, "low"),
    height = placementHeight(BARRACKS_MODEL_ID, "low");
  if (!footprint || !height) return compoundAsset("compound-facility.barracks", "Camp barracks", 18, 8, 9, 3, 2);
  const asset = bvFacilityAsset(BARRACKS_MODEL_ID, [
      {
        id: "main",
        position: [footprint.centerX, 0, footprint.centerZ + footprint.halfZ],
        normalXZ: [0, 1],
        clearWidth: 2
      }
    ]),
    margin = 3,
    w = footprint.halfX + margin,
    d = footprint.halfZ + margin;
  return {
    ...asset,
    minimumSite: [
      {
        outer: [
          [-w, -d],
          [w, -d],
          [w, d],
          [-w, d]
        ],
        holes: []
      }
    ]
  };
}
/** A camp street: a cart's width and a man's either side, between the barracks' rows (plan §5.2.1 (b), step 4). */
const CAMP_STREET_METERS = 4;
/** Camp streets apart along a road, as deep as their land block allows up to this. */
const CAMP_STREET_SPACING_METERS = 40;
const CAMP_STREET_MAX_METERS = 160;
/** Camp streets a fort lays at most, a few at a time while its camp still wants room. */
const CAMP_STREETS_MAX = 16;
const CAMP_STREETS_AT_ONCE = 2;

/** The land the camp and the huts stand on: the land blocks clear of the castle's precinct and the open ground
 * before it (its glacis), and of every feature; with no bridge over its waters, those on the castle's own bank
 * (plan §5.2.1 (c)). */
function campLand(doc: VectorCityDocument, gate: Point) {
  const blocks = deriveVectorBlocks(doc, [...featureReservations(doc), ...vectorCastleGlacis(doc)]),
    water = allVectorWater(doc);
  if (Object.keys(doc.connections.bridges).length || !water.length) return blocks;
  const home = regionBoolean(doc.site!.domain, water, "difference").filter(p => containsRegion([p], gate));
  return home.length ? blocks.filter(b => containsRegion(home, polygonCentroid(b.outer))) : blocks;
}

/**
 * Lays up to `count` camp streets into the land blocks nearest `near` (plan §5.2.1 (b), step 4): straight lanes from a
 * road into its block, as the town engine's lanes are, so the camp's barracks find frontage beyond the roads'. Their
 * ids are added to `owned`. Returns how many were laid.
 */
function layCampStreets(doc: VectorCityDocument, blocks: VectorBlock[], near: Point, owned: string[], count: number) {
  const mouths = owned.map(id =>
    doc.paths[id].source.kind === "curve" ? doc.paths[id].source.segments[0].from : near
  );
  const candidates = blocks
    .filter(b => b.reachable)
    .flatMap(block =>
      block.frontage.flatMap(f => {
        const tangent: Point = [(f.to[0] - f.from[0]) / f.lengthMeters, (f.to[1] - f.from[1]) / f.lengthMeters],
          found: { block: VectorBlock; pathId: string; p: Point; normal: Point; depth: number }[] = [];
        for (
          let offset = CAMP_STREET_SPACING_METERS / 2;
          offset + 2 < f.lengthMeters;
          offset += CAMP_STREET_SPACING_METERS
        ) {
          const p: Point = [f.from[0] + tangent[0] * offset, f.from[1] + tangent[1] * offset];
          let normal: Point = [-tangent[1], tangent[0]];
          if (!containsRegion([block], [p[0] + normal[0] * 0.1, p[1] + normal[1] * 0.1]))
            normal = [-normal[0], -normal[1]];
          let depth = 0;
          while (
            depth + 10 <= CAMP_STREET_MAX_METERS &&
            containsRegion([block], [p[0] + normal[0] * (depth + 10), p[1] + normal[1] * (depth + 10)])
          )
            depth += 10;
          if (depth >= 40) found.push({ block, pathId: f.pathId, p, normal, depth: depth - 6 });
        }
        return found;
      })
    )
    .sort((a, b) => Math.hypot(a.p[0] - near[0], a.p[1] - near[1]) - Math.hypot(b.p[0] - near[0], b.p[1] - near[1]));
  let laid = 0;
  for (const c of candidates) {
    if (laid >= count) break;
    if (mouths.some(m => Math.hypot(m[0] - c.p[0], m[1] - c.p[1]) < CAMP_STREET_SPACING_METERS * 0.75)) continue;
    const parent = doc.paths[c.pathId],
      anchor = nearestRoadAnchor(parent, c.p),
      start = evaluateAnchor(parent, anchor),
      end: Point = [c.p[0] + c.normal[0] * c.depth, c.p[1] + c.normal[1] * c.depth];
    let id = `compound:camp-street:${owned.length}`;
    while (doc.paths[id]) id += "x";
    const street: VectorPath = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([start, end], "polyline", false),
      width: { leftMeters: CAMP_STREET_METERS / 2, rightMeters: CAMP_STREET_METERS / 2, stations: [] }
    };
    try {
      const surface = pathSurface(street),
        allowed = regionBoolean([c.block], [pathSurface(parent)], "union");
      if (regionBoolean([surface], allowed, "difference").reduce((n, p) => n + regionArea(p), 0) > 8) continue;
      if (
        Object.values(doc.paths)
          .filter(p => p.role !== "wall" && p.id !== parent.id)
          .some(p => regionsOverlap([surface], [pathSurface(p)], 1e-5))
      )
        continue;
    } catch {
      continue;
    }
    doc.paths[id] = street;
    joinVectorGenerationAnchors(doc, [anchor, { pathId: id, segmentId: "segment:0", t: 0 }]);
    owned.push(id);
    mouths.push(start);
    laid++;
  }
  if (laid) rebuildRoadGraph(doc);
  return laid;
}

/** A soldiers' tent, drawn as its massing until the camp's tent model stands in MV (plan G5). */
const TENT = compoundAsset("compound-facility.tent", "Soldiers' tent", 6, 4, 3, 1.5, 1.5);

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
    pathIds: string[] = [],
    barracks = barracksAsset();
  let land = campLand(doc, gate);
  for (let n = 0; left > 0; n++) {
    const big = left > CAMP_TENT_CAPACITY,
      place = () =>
        (big &&
          placeCompoundBuilding(
            doc,
            context.settings,
            { id: `compound:camp:barracks:${n}`, asset: barracks },
            gate,
            land
          )) ||
        placeCompoundBuilding(doc, context.settings, { id: `compound:camp:tent:${n}`, asset: TENT }, gate, land);
    let placed = place();
    while (
      !placed &&
      pathIds.length < CAMP_STREETS_MAX &&
      layCampStreets(doc, land, gate, pathIds, Math.min(CAMP_STREETS_AT_ONCE, CAMP_STREETS_MAX - pathIds.length))
    ) {
      land = campLand(doc, gate);
      placed = place();
    }
    if (!placed) break;
    const room = placed.id.includes(":barracks:") ? CAMP_BARRACKS_CAPACITY : CAMP_TENT_CAPACITY,
      housed = Math.min(left, room);
    entries.push({ id: placed.id, role: "camp", capacity: room, housed });
    placementIds.push(placed.id);
    left -= housed;
  }
  // The support huts before the gate (plan §4.0 (2) 4).
  const huts = placeSupportHuts(doc, context.settings, context.supportDwellings, gate, land);
  if (left > 0) reasons.push("compound-camp-room");
  return {
    placementIds: [...placementIds, ...huts],
    pathIds,
    entries,
    districts: [compoundSupportDistrict(doc)],
    reasons
  };
}
