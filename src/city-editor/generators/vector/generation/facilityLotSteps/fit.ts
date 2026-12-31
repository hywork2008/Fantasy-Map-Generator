import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { facilityUseOf } from "@/city-editor/generators/facilityUses";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { intersectConvex, plotArea } from "@/city-editor/generators/parcelGeometry";
import type { FacilityLines } from "@/city-editor/generators/vector/generation/facilityLines";
import { type Box, boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import type { VectorPerimeterPlan } from "@/city-editor/generators/vector/generation/perimeterPlan/types";
import { waterDistance } from "@/city-editor/generators/vector/generation/urbanPacking";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { regionsExceed, regionsOverlap, ringSurelyInside } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { FacilityLot, FacilityLots } from "./lots";
import { joinedParcel, wastedLand } from "./parcel";
import { frontOffsets, type SeedFrame, translationAt } from "./seedFrame";
import type { SiteTests } from "./siteTests";

/** A placement wasting less than this is as tight as the lots allow. */
export const WASTE_GOOD_ENOUGH_M2 = 5;

/** A lot sharing no more than this with a site is not under it. */
const LEAST_SHARED_M2 = 0.5;

/** Whether two boxes may share more than `area`: what lies in them shares no more than they do. */
const boxesShare = (a: Box, b: Box, area: number) => {
  const width = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX),
    height = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return width > 0 && height > 0 && width * height > area * 0.99;
};

/** What the search for a facility's place reads. */
export interface LotGround {
  doc: VectorCityDocument;
  plan: VectorPerimeterPlan;
  lines: FacilityLines;
  lots: FacilityLots;
  tests: SiteTests;
  compactV2: boolean;
}

export interface FacilityDemand {
  request: BVFacilityRequest;
  entrance: BVFacilityRequest["asset"]["entrances"][number];
  /** A core facility placed on the edge of an unwalled town. */
  spilt: boolean;
}

/** A facility on the lots it takes. */
export interface FacilityFit {
  placement: VectorPlacement;
  under: FacilityLot[];
  site: VectorPolygon;
  /** The land it wastes. */
  area: number;
}

/** The slide along the seed lot's front that wastes the least land. */
export function bestFit(ground: LotGround, demand: FacilityDemand, frame: SeedFrame): FacilityFit | undefined {
  const { front, seed, width } = frame,
    row = ground.lots.within(boxOf([front.a, front.b], width)).filter(l => l.cellId === seed.cellId);
  let best: FacilityFit | undefined;
  for (const offset of frontOffsets(frame, row)) {
    const fit = fitAt(ground, demand, frame, offset, best?.area);
    if (!fit) continue;
    best = fit;
    if (fit.area < WASTE_GOOD_ENOUGH_M2) break;
  }
  return best;
}

/** The facility at one offset; undefined where it does not fit or wastes no less than `bestArea`. */
function fitAt(
  ground: LotGround,
  demand: FacilityDemand,
  frame: SeedFrame,
  offset: number,
  bestArea: number | undefined
): FacilityFit | undefined {
  const { doc, lots, tests, compactV2 } = ground,
    { asset, riverbankMaxDistanceMeters } = demand.request,
    { seed, rotate } = frame,
    counted = seed.core || demand.spilt,
    translation = translationAt(frame, offset),
    moved = (p: Point): Point => [p[0] + translation[0], p[1] + translation[1]],
    transform = (p: Point) => moved(rotate(p)),
    hull = frame.outline.map(moved);
  // The lots under the site, all of one street block and none taken.
  const under: FacilityLot[] = [],
    box = boxOf(hull);
  for (const l of lots.within(box)) {
    if (!boxesShare(box, l.box, LEAST_SHARED_M2)) continue;
    if (!(Math.abs(plotArea(intersectConvex(hull, l.hull))) > LEAST_SHARED_M2)) continue;
    if (lots.used.has(l.i) || l.cellId !== seed.cellId) return;
    under.push(l);
  }
  if (!under.length) return;
  if (!lots.cellAllows(seed.cellId, under.length, counted)) return;
  if (!tests.fitsBlock(hull, seed.cellId)) return;
  // The facility takes its own outline, not the lots under it: the houses of those lots keep what the building
  // leaves of them, so the row runs on wall to wall (pre-acceptance U3). Its outline keeps off land taken.
  const outline: VectorPolygon = { outer: hull, holes: [] };
  if (tests.onTakenLand(outline) || tests.onProtectedLand(outline) || tests.crossesLine(outline)) return;
  const footprint = asset.footprint.map(p => ({
    outer: p.outer.map(transform),
    holes: p.holes.map(h => h.map(transform))
  }));
  // The building stands wholly on its parcel (the samples can miss a corner across the block's edge).
  if (!footprint.every(f => ringSurelyInside(f.outer, hull)) && regionsExceed(footprint, [outline], 1e-5)) return;
  if (riverbankMaxDistanceMeters !== undefined && waterDistance(doc, [outline]) > riverbankMaxDistanceMeters) return;
  const door = doorOnFront(ground, frame, transform(demand.entrance.point), hull);
  if (!door) return;
  // A slide that wastes no less than the best one is not taken, whatever its parcel would be.
  const waste = wastedLand(ground, frame, under, outline, bestArea);
  if (!waste || (bestArea !== undefined && waste.area >= bestArea)) return;
  const { area, leftovers } = waste;
  // On burgage plots the house fronts' leftovers stay yard: joined to the parcel they made slivers and spikes
  // and reached the streets the fronts lie on (B3 lays facilities on whole plots instead).
  const joined =
      leftovers.length && !ground.plan.plotFabric
        ? joinedParcel(tests, outline, leftovers, footprint, door.point)
        : undefined,
    site = joined ?? outline;
  // On compact-v2 inside the wall, account for every unused lot in this street block that the final
  // facility site (including absorbed parcel leftovers) overlaps at housing tolerance (1e-5 m²),
  // not only lots exceeding the 0.5 m² seed threshold, so the block never loses all its houses.
  let blocked = under;
  if (compactV2 && seed.core) {
    blocked = lots.within(boxOf(site.outer)).filter(
      l =>
        !lots.used.has(l.i) &&
        l.cellId === seed.cellId &&
        // A convex lot under the outline by half a square metre is under the parcel, which holds the outline.
        ((l.convex && under.includes(l)) || regionsOverlap([{ outer: l.polygon, holes: [] }], [site], 1e-5))
    );
    if (!lots.cellAllows(seed.cellId, blocked.length, counted)) return;
  }
  const placement = facilityPlacement(doc, demand, frame, translation, outline, site, footprint, door);
  return { placement, under: blocked, site, area };
}

interface FrontDoor {
  point: Point;
  outward: Point;
  /** Its end on the line the lots face. */
  end: Point;
  line: { accessIndex: 0 } | { fabricLine: string };
  access?: CurveAnchor;
}

/** The door on the front, joined to the line the lots face. */
function doorOnFront(
  { doc, lines }: LotGround,
  { front, inward }: SeedFrame,
  door: Point,
  hull: Point[]
): FrontDoor | undefined {
  const line = lines.lines[front.k];
  let end = nearestOnPolyline(door, line.points).point,
    access: CurveAnchor | undefined;
  if (line.fabric === undefined) {
    access = nearestRoadAnchor(doc.paths[line.road], door);
    end = evaluateAnchor(doc.paths[line.road], access);
  }
  let point = door;
  if (!pointInPolygon(point, hull)) {
    // A door just outside the parcel (the site's own front) moves back onto it.
    point = [door[0] + inward[0] * 0.3, door[1] + inward[1] * 0.3];
    if (!pointInPolygon(point, hull)) return;
  }
  const reach = Math.hypot(end[0] - point[0], end[1] - point[1]);
  if (reach < 0.01) return;
  return {
    point,
    outward: [(end[0] - point[0]) / reach, (end[1] - point[1]) / reach],
    end,
    line: line.fabric === undefined ? { accessIndex: 0 } : { fabricLine: line.fabric },
    access
  };
}

function facilityPlacement(
  doc: VectorCityDocument,
  { request, entrance }: FacilityDemand,
  { angle, seed }: SeedFrame,
  position: Point,
  outline: VectorPolygon,
  site: VectorPolygon,
  footprint: VectorPolygon[],
  door: FrontDoor
): VectorPlacement {
  const { asset } = request;
  let id = `urban:${request.id}`;
  while (doc.placements[id]) id += "x";
  return {
    id,
    modelId: asset.bvModel?.id ?? asset.id,
    position,
    facingDegrees: ((((angle * 180) / Math.PI) % 360) + 360) % 360,
    origin: "automatic",
    editPolicy: "editable",
    site,
    accesses: door.access ? [door.access] : [],
    building: {
      kind: "facility",
      label: asset.name,
      districtId: seed.cellId,
      provenance: asset.bvModel ? "bv" : "provisional",
      dimensionSource: asset.dimensionSource ?? "Provisional dimensions",
      ...(asset.bvModel ? {} : { heightMeters: 6 }),
      footprint,
      reserved: [site],
      entrances: [
        {
          id: entrance.id,
          point: door.point,
          outward: door.outward,
          widthMeters: entrance.widthMeters,
          connector: [door.point, door.end],
          ...door.line
        }
      ],
      dwellings: asset.residentialDwellings ?? 0,
      floorFootprintMeters2: 0,
      storeys: 0,
      residentialShare: 0,
      pool: facilityUseOf(request),
      // Measured from the building's own outline, as the search for a riverside place does.
      ...(request.riverbankMaxDistanceMeters !== undefined
        ? { riverbankDistanceMeters: waterDistance(doc, [outline]) }
        : {})
    }
  };
}
