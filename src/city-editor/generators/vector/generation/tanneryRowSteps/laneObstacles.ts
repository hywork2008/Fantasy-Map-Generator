import RBush from "rbush";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { type Box, boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** Width of a tanners' lane: a cart's way. */
export const TANNERS_LANE_METERS = 3;
/** Keeps tanners' lanes clear of projecting wall and gate towers outside the town wall without inflating wall polygons
 * (inflating tight wall corners via `pathSurface` can throw `width-fold`). */
const WALL_TOWER_CLEARANCE_METERS = 6;

export function tannersLanePath(id: string, points: Point[]): VectorPath {
  return {
    id,
    revision: 0,
    role: "road",
    origin: "automatic",
    editPolicy: "editable",
    source: curveSource(points, "polyline", false),
    width: { leftMeters: TANNERS_LANE_METERS / 2, rightMeters: TANNERS_LANE_METERS / 2, stations: [] }
  };
}

export interface LaneObstacle extends Box {
  polygon: VectorPolygon;
  /** Path of a road, which a lane may meet where it leaves it. */
  road?: string;
  /** A yard: the lane runs close along its front, so it is kept at a smaller clearance. */
  yard?: boolean;
}

/** The band along a town wall that lanes keep out of. */
interface WallKeepout {
  line: Point[];
  minCenterDist: number;
  box: Box;
}

export type LaneObstacles = ReturnType<typeof createLaneObstacles>;

/** Everything a lane keeps off, indexed by box, and the roads it may run to. */
export function createLaneObstacles(
  doc: VectorCityDocument,
  /** The yards the lanes serve. */
  placed: readonly string[],
  ctx: { water: VectorPolygon[]; setAside: VectorPolygon[]; half: number }
) {
  const wallPaths = Object.values(doc.paths).filter(p => p.role === "wall"),
    wallKeepouts = wallPaths.map(wallKeepout).filter(w => w !== undefined),
    obstacles = new RBush<LaneObstacle>(),
    roads: VectorPath[] = [];
  obstacles.load([
    ...[...ctx.water, ...ctx.setAside, ...wallPaths.map(p => pathSurface(p))].map(polygon => ({
      ...boxOf(polygon.outer),
      polygon
    })),
    ...placed
      .flatMap(id => doc.placements[id]?.building?.reserved ?? [])
      .map(polygon => ({ ...boxOf(polygon.outer), polygon, yard: true }))
  ]);
  const addRoad = (p: VectorPath) => {
    const polygon = pathSurface(p);
    roads.push(p);
    obstacles.insert({ ...boxOf(polygon.outer), polygon, road: p.id });
  };
  for (const p of Object.values(doc.paths)) if (p.role === "road") addRoad(p);
  const nearWall = (p: Point, extra = 0) =>
    wallKeepouts.some(
      w =>
        p[0] >= w.box.minX - extra &&
        p[0] <= w.box.maxX + extra &&
        p[1] >= w.box.minY - extra &&
        p[1] <= w.box.maxY + extra &&
        nearestOnPolyline(p, w.line).dist < w.minCenterDist + extra
    );
  /** Whether a polyline comes near a wall, sampled every two metres. */
  const lineNearWall = (points: Point[]) => {
    if (!wallKeepouts.length) return false;
    for (let i = 0; i < points.length; i++) {
      if (nearWall(points[i])) return true;
      if (i + 1 < points.length) {
        const a = points[i],
          b = points[i + 1],
          len = Math.hypot(b[0] - a[0], b[1] - a[1]),
          steps = Math.ceil(len / 2);
        for (let k = 1; k < steps; k++)
          if (nearWall([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps])) return true;
      }
    }
    return false;
  };
  /** `except`: the road the lane leaves, or every road (`true`). */
  const blocked = (surface: VectorPolygon, except?: string | true) =>
    surface.outer.some(p => Math.abs(p[0]) > ctx.half || Math.abs(p[1]) > ctx.half) ||
    obstacles
      .search(boxOf(surface.outer))
      .some(o => (except === true ? !o.road : o.road !== except) && regionsOverlap([surface], [o.polygon], 1e-5));
  return {
    half: ctx.half,
    roads,
    wallKeepouts,
    addRoad,
    nearWall,
    lineNearWall,
    blocked,
    search: (box: Box) => obstacles.search(box),
    /** Whether a lane along `points` keeps clear of all but the roads; `onFold` where its surface cannot be drawn. */
    laneClear(points: Point[], onFold: boolean): boolean {
      if (lineNearWall(points)) return false;
      try {
        return !blocked(pathSurface(tannersLanePath("tanners-lane-probe", points)), true);
      } catch {
        return onFold;
      }
    }
  };
}

function wallKeepout(p: VectorPath): WallKeepout | undefined {
  const line = samplePath(p).map(s => s.point);
  if (line.length < 2) return undefined;
  const halfWall = Math.max(
    p.width.leftMeters,
    p.width.rightMeters,
    ...p.width.stations.flatMap(st => [st.leftMeters, st.rightMeters])
  );
  const minCenterDist = halfWall + TANNERS_LANE_METERS / 2 + WALL_TOWER_CLEARANCE_METERS;
  return { line, minCenterDist, box: boxOf(line, minCenterDist) };
}
