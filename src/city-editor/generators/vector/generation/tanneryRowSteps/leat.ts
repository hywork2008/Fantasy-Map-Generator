import { convexHull, nearestOnPolyline } from "@/city-editor/generators/geom";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { ROW_WALL_CLEARANCE_METERS } from "./rowLand";

/** Shortest run worth a leat, in yards. */
export const LEAT_MIN_YARDS = 3;
/** Width of a tanners' leat, and the ground kept between it and the river. */
const LEAT_WIDTH_METERS = 2.5;
const LEAT_ISLAND_METERS = 6;
/** Steepest slant of a leat's offtake and outfall off the river. */
const LEAT_SLANT = (35 * Math.PI) / 180;
/** Shortest run of the offtake and the outfall along the river. */
const LEAT_LEAD_METERS = 15;

/** What a leat keeps off. */
interface LeatObstacles {
  roads: VectorPolygon[];
  walls: Point[][];
  setAside: VectorPolygon[];
  protectedLand: VectorPolygon[];
  occupied: VectorPolygon[];
  half: number;
}

/** The path, the bank its yards line, and the ground between it and the river. */
interface TannersLeat {
  path: VectorPath;
  bank: Point[];
  island: VectorPolygon[];
}

/**
 * A tanners' leat for a bank run too bent for a row (tanners' row plan §6, method B): a straight channel parallel to
 * the run's chord, landward of every bend of the bank by LEAT_ISLAND_METERS, drawn off the river at the run's upstream
 * end and returned at its downstream end. It crosses no road (no new bridge to judge), wall, set-aside land or placed
 * site, and stays in the frame.
 */
export function tryTannersLeat(
  doc: VectorCityDocument,
  run: { bank: Point[]; landSide: 1 | -1 },
  options: { frontageMeters: number },
  index: number,
  ctx: LeatObstacles
): TannersLeat | undefined {
  // A run reaching the frame's edge is cut back until its leat stays inside: the bank beyond goes on unseen.
  const inside = (p: Point) => Math.abs(p[0]) <= ctx.half - 2 && Math.abs(p[1]) <= ctx.half - 2;
  let bankRun = run.bank;
  while (bankRun.length > 2 && !bankRun.every(inside)) bankRun = bankRun.slice(0, -1);
  for (let tries = 0; tries < 40 && bankRun.length > 2; tries++) {
    const leat = leatFor(doc, { ...run, bank: bankRun }, options, index, ctx);
    if (leat !== "frame") return leat;
    bankRun = bankRun.slice(0, Math.max(2, bankRun.length - Math.max(1, Math.round(bankRun.length / 20))));
  }
  return undefined;
}

/** The leat along one bank run; "frame" when it would leave the map's frame. */
function leatFor(
  doc: VectorCityDocument,
  run: { bank: Point[]; landSide: 1 | -1 },
  options: { frontageMeters: number },
  index: number,
  ctx: LeatObstacles
): TannersLeat | undefined | "frame" {
  const a = run.bank[0],
    b = run.bank.at(-1)!,
    l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l < LEAT_LEAD_METERS * 2 + options.frontageMeters * LEAT_MIN_YARDS) return undefined;
  const u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
    n: Point = [-u[1] * run.landSide, u[0] * run.landSide],
    bulge = Math.max(...run.bank.map(q => (q[0] - a[0]) * n[0] + (q[1] - a[1]) * n[1])),
    h = Math.max(0, bulge) + LEAT_ISLAND_METERS + LEAT_WIDTH_METERS / 2,
    // The offtake and the outfall slant at most LEAT_SLANT off the river, as a weir-fed channel leaves it.
    lead = Math.max(LEAT_LEAD_METERS, h / Math.tan(LEAT_SLANT)),
    at = (along: number, out: number): Point => [a[0] + u[0] * along + n[0] * out, a[1] + u[1] * along + n[1] * out],
    // Into the river a little at each end, so the leat's water meets the river's.
    points: Point[] = [at(0, -1), at(lead, h), at(l - lead, h), at(l, -1)];
  if (l - 2 * lead < options.frontageMeters * LEAT_MIN_YARDS) return undefined;
  if (points.some(p => Math.abs(p[0]) > ctx.half - 2 || Math.abs(p[1]) > ctx.half - 2)) return "frame";
  const path: VectorPath = {
    id: `urban-tanners-leat:${index}`,
    revision: 0,
    role: "river",
    origin: "automatic",
    editPolicy: "editable",
    source: curveSource(points, "polyline", false),
    width: { leftMeters: LEAT_WIDTH_METERS / 2, rightMeters: LEAT_WIDTH_METERS / 2, stations: [] }
  };
  while (doc.paths[path.id]) path.id += "x";
  let surface: VectorPolygon;
  try {
    surface = pathSurface(path);
  } catch {
    return undefined;
  }
  const meets = (r: VectorPolygon) => regionsOverlap([surface], [r], 1e-5);
  if (ctx.roads.some(meets)) return undefined;
  if ([...ctx.setAside, ...ctx.protectedLand, ...ctx.occupied].some(meets)) return undefined;
  if (ctx.walls.some(w => points.some(p => nearestOnPolyline(p, w).dist < ROW_WALL_CLEARANCE_METERS))) return undefined;
  // The yards' bank: the leat's land edge along its straight reach.
  const edge = LEAT_WIDTH_METERS / 2 + 0.1,
    bank = [at(lead + edge, h + edge), at(l - lead - edge, h + edge)];
  // The ground between leat and river, as the hull of both less any water.
  let island: VectorPolygon[] = [];
  try {
    island = regionBoolean(
      [{ outer: convexHull([...run.bank, ...points]), holes: [] }],
      [surface, ...allVectorWater(doc)],
      "difference"
    ).filter(r => regionArea(r) > 1);
  } catch {
    island = [];
  }
  return { path, bank, island };
}
