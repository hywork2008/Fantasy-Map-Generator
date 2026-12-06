import type { HistoricalPeriod, TempleType } from "@/city-editor/types/document";
import type { Cell, Point } from "@/city-editor/types/geometry";
import {
  nearestOnPolyline,
  pointInPolygon,
  polygonArea,
  polylineCrossesSegment,
  polylineTangent,
  segmentsIntersect
} from "./geom";
import { civicYardMeters, plazaFootprintMeters, templeCellCount, templeReservationMeters } from "./housing";

const MAX_CIVIC_CELLS = 12;

export interface OrientedRect {
  center: Point;
  length: number;
  width: number;
  rotation: number;
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function closeRing(points: Point[]): Point[] {
  return points.length ? [...points, points[0]] : [];
}

function foldAxis(angle: number): number {
  let a = angle;
  while (a <= -Math.PI / 2) a += Math.PI;
  while (a > Math.PI / 2) a -= Math.PI;
  return a;
}

/** Long-axis angle (CCW from +X) matching the nearest guide polyline. */
export function civicOrientation(point: Point, guides: Point[][]): number {
  let bestDist = Number.POSITIVE_INFINITY;
  let tangent: Point = [1, 0];
  for (const line of guides) {
    if (line.length < 2) continue;
    const hit = nearestOnPolyline(point, line);
    if (hit.dist < bestDist) {
      bestDist = hit.dist;
      tangent = polylineTangent(line, hit.segIndex);
    }
  }
  if (!Number.isFinite(bestDist) || bestDist === Number.POSITIVE_INFINITY) return 0;
  return foldAxis(Math.atan2(tangent[1], tangent[0]));
}

/**
 * 寺院（バシリカ）の長軸向き（回転角ラジアン）を決定するハイブリッドルール。
 * 1. 街路・広場ガイドラインに沿うベース長軸角度（baseAngle）を基準とする。
 * 2. 広場が至近にあり、正面玄関（-X方向）を広場に向けられる場合は、広場対面を優先。
 * 3. それ以外は、時代設定（HistoricalPeriod）の東西軸ルールを適用：
 *    - 古代・初期中世 (classicalAntiquity, earlyMedieval):
 *      初期キリスト教バシリカの西方指向（Occidentation: アプスが西、玄関が東）
 *    - 盛期中世以降 (highMedieval, lateMedieval, ageOfExploration など):
 *      中世カテドラルの東方指向（Ad Orientem: アプスが東、玄関が西）
 */
export function orientTempleHybrid(
  point: Point,
  baseAngle: number,
  plazaPoint?: Point | null,
  period?: HistoricalPeriod
): number {
  let a1 = baseAngle;
  while (a1 < 0) a1 += Math.PI * 2;
  while (a1 >= Math.PI * 2) a1 -= Math.PI * 2;
  const a2 = (a1 + Math.PI) % (Math.PI * 2);

  // 1. 広場との位置関係の評価
  if (plazaPoint) {
    const dx = plazaPoint[0] - point[0];
    const dy = plazaPoint[1] - point[1];
    const distToPlaza = Math.hypot(dx, dy);

    // 広場から一定距離以内（近傍）にある場合
    if (distToPlaza > 1e-3 && distToPlaza <= 300) {
      const ux = dx / distToPlaza;
      const uy = dy / distToPlaza;

      // 正面玄関（ローカル -X）のワールド方向ベクトル: (-cos(a), -sin(a))
      // 広場への投影内積: dot(entrance, uPlaza) = -(cos(a)*ux + sin(a)*uy)
      const dotA1 = -(Math.cos(a1) * ux + Math.sin(a1) * uy);
      const dotA2 = -(Math.cos(a2) * ux + Math.sin(a2) * uy);

      // 広場が長軸に対して明確に一方の端にある場合（直交に近くない）
      if (Math.abs(dotA1) >= 0.25) {
        return dotA1 >= dotA2 ? a1 : a2;
      }
    }
  }

  // 2. 時代設定による東西軸ルール
  // アプス（ローカル +X）のワールドX方向成分: cos(a)
  // 古代・初期中世: アプスが西（cos(a) < 0）
  // 盛期中世以降: アプスが東（cos(a) > 0）
  const isAncientOrEarly = period === "classicalAntiquity" || period === "lateAntiquity" || period === "earlyMedieval";

  if (isAncientOrEarly) {
    // 西向きアプス（cos(a) がより小さい / 負の方）
    return Math.cos(a1) <= Math.cos(a2) ? a1 : a2;
  } else {
    // 東向きアプス（cos(a) がより大きい / 正の方）
    return Math.cos(a1) >= Math.cos(a2) ? a1 : a2;
  }
}

export function orientedRectCorners(rect: OrientedRect): Point[] {
  const hx = rect.length / 2;
  const hy = rect.width / 2;
  const c = Math.cos(rect.rotation);
  const s = Math.sin(rect.rotation);
  const corners: Point[] = [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy]
  ];
  return corners.map(([x, y]) => [rect.center[0] + x * c - y * s, rect.center[1] + x * s + y * c] as Point);
}

export function pointInOrientedRect(point: Point, rect: OrientedRect): boolean {
  const dx = point[0] - rect.center[0];
  const dy = point[1] - rect.center[1];
  const c = Math.cos(-rect.rotation);
  const s = Math.sin(-rect.rotation);
  const x = dx * c - dy * s;
  const y = dx * s + dy * c;
  return Math.abs(x) <= rect.length / 2 && Math.abs(y) <= rect.width / 2;
}

export function orientedRectBoundarySamples(rect: OrientedRect, perEdge = 8): Point[] {
  const corners = orientedRectCorners(rect);
  const samples = [...corners];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    for (let k = 1; k < perEdge; k++) {
      const t = k / perEdge;
      samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return samples;
}

const BOX_EPS = 1e-6;

/** Distance from the rectangle to an open polyline. Negative (signed penetration) when intersecting. */
export function orientedRectPolylineDistance(rect: OrientedRect, line: Point[]): number {
  if (line.length < 2) return Number.POSITIVE_INFINITY;
  const corners = orientedRectCorners(rect);
  let intersects = false;
  let maxPenetration = 0;

  const hx = rect.length / 2;
  const hy = rect.width / 2;
  const cos = Math.cos(-rect.rotation);
  const sin = Math.sin(-rect.rotation);

  const getPenetration = (pt: Point): number => {
    const dx = pt[0] - rect.center[0];
    const dy = pt[1] - rect.center[1];
    const x = Math.abs(dx * cos - dy * sin);
    const y = Math.abs(dx * sin + dy * cos);
    if (x <= hx && y <= hy) {
      return Math.min(hx - x, hy - y);
    }
    return 0;
  };

  let boxMinX = Number.POSITIVE_INFINITY;
  let boxMinY = Number.POSITIVE_INFINITY;
  let boxMaxX = Number.NEGATIVE_INFINITY;
  let boxMaxY = Number.NEGATIVE_INFINITY;
  for (const corner of corners) {
    boxMinX = Math.min(boxMinX, corner[0]);
    boxMinY = Math.min(boxMinY, corner[1]);
    boxMaxX = Math.max(boxMaxX, corner[0]);
    boxMaxY = Math.max(boxMaxY, corner[1]);
  }

  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    // A segment clear of the rectangle's bounding box neither penetrates nor crosses it. Once an
    // earlier segment hit with no penetration yet, later segments still feed the fallback below.
    if (
      !(intersects && maxPenetration === 0) &&
      (Math.max(a[0], b[0]) < boxMinX - BOX_EPS ||
        Math.min(a[0], b[0]) > boxMaxX + BOX_EPS ||
        Math.max(a[1], b[1]) < boxMinY - BOX_EPS ||
        Math.min(a[1], b[1]) > boxMaxY + BOX_EPS)
    )
      continue;
    const penA = getPenetration(a);
    if (penA > 0) {
      intersects = true;
      maxPenetration = Math.max(maxPenetration, penA);
    }
    const penB = getPenetration(b);
    if (penB > 0) {
      intersects = true;
      maxPenetration = Math.max(maxPenetration, penB);
    }
    for (let k = 0; k < corners.length; k++) {
      if (segmentsIntersect(a, b, corners[k], corners[(k + 1) % corners.length])) {
        intersects = true;
      }
    }
    if (intersects && maxPenetration === 0) {
      const hit = nearestOnPolyline(rect.center, [a, b]);
      const penMid = getPenetration(hit.point);
      if (penMid > 0) maxPenetration = Math.max(maxPenetration, penMid);
      else maxPenetration = 0.5;
    }
  }

  if (intersects) return -Math.max(0.1, maxPenetration);

  // Same per-segment arithmetic as nearestOnPolyline; segments whose bounding box is farther from the
  // rectangle's box than the best distance so far cannot improve it.
  const samples = orientedRectBoundarySamples(rect);
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const gapX = Math.max(0, boxMinX - Math.max(a[0], b[0]), Math.min(a[0], b[0]) - boxMaxX);
    const gapY = Math.max(0, boxMinY - Math.max(a[1], b[1]), Math.min(a[1], b[1]) - boxMaxY);
    if (Math.hypot(gapX, gapY) > min + BOX_EPS) continue;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    for (const p of samples) {
      const t = lenSq === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
      const dist = Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
      if (dist < min) min = dist;
    }
  }
  return min;
}

export interface PolylineHazard {
  points: Point[];
  clearance: number;
}

function hazardGap(rect: OrientedRect, hazards: PolylineHazard[]): number {
  let min = Number.POSITIVE_INFINITY;
  for (const hazard of hazards) {
    if (hazard.points.length < 2) continue;
    min = Math.min(min, orientedRectPolylineDistance(rect, hazard.points) - hazard.clearance);
  }
  return min;
}

/** Slide a rectangle off nearby polylines along the local outward normal or tangent. */
export function nudgeRectOffPolylines(rect: OrientedRect, hazards: PolylineHazard[], maxShift = 48): OrientedRect {
  let current: OrientedRect = { ...rect, center: [rect.center[0], rect.center[1]] };
  const origin = current.center;
  for (let iter = 0; iter < 24; iter++) {
    let worst: { gap: number; nx: number; ny: number } | null = null;
    for (const hazard of hazards) {
      if (hazard.points.length < 2) continue;
      const dist = orientedRectPolylineDistance(current, hazard.points);
      const samples = [current.center, ...orientedRectBoundarySamples(current, dist < hazard.clearance ? 16 : 8)];
      for (const p of samples) {
        const hit = nearestOnPolyline(p, hazard.points);
        const sampleGap = (dist <= 0 ? dist : hit.dist) - hazard.clearance;
        if (worst !== null && sampleGap >= worst.gap) continue;
        let dx = current.center[0] - hit.point[0];
        let dy = current.center[1] - hit.point[1];
        let len = Math.hypot(dx, dy);
        if (len < 1e-6) {
          const tangent = polylineTangent(hazard.points, hit.segIndex);
          dx = -tangent[1];
          dy = tangent[0];
          len = 1;
        } else {
          dx /= len;
          dy /= len;
        }
        worst = { gap: sampleGap, nx: dx, ny: dy };
      }
    }
    if (!worst || worst.gap >= -0.05) return current;
    const baseStep = Math.min(8, Math.max(1.2, -worst.gap + 0.8));
    const candidates: Point[] = [];
    for (const factor of [1, 0.5, 0.25]) {
      const step = baseStep * factor;
      candidates.push(
        [current.center[0] + worst.nx * step, current.center[1] + worst.ny * step],
        [current.center[0] - worst.nx * step, current.center[1] - worst.ny * step],
        [current.center[0] - worst.ny * step, current.center[1] + worst.nx * step],
        [current.center[0] + worst.ny * step, current.center[1] - worst.nx * step]
      );
    }
    let best = current;
    let bestGap = hazardGap(current, hazards);
    for (const center of candidates) {
      if (Math.hypot(center[0] - origin[0], center[1] - origin[1]) > maxShift) continue;
      const trial = { ...current, center };
      const trialGap = hazardGap(trial, hazards);
      if (trialGap > bestGap) {
        bestGap = trialGap;
        best = trial;
      }
    }
    if (best.center[0] === current.center[0] && best.center[1] === current.center[1]) return current;
    current = best;
  }
  return current;
}

export function polygonHitsOrientedRect(polygon: Point[], rect: OrientedRect): boolean {
  if (polygon.length < 3) return false;
  const corners = orientedRectCorners(rect);
  if (corners.some(p => pointInPolygon(p, polygon))) return true;
  if (polygon.some(p => pointInOrientedRect(p, rect))) return true;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    for (let k = 0; k < corners.length; k++) {
      if (segmentsIntersect(a, b, corners[k], corners[(k + 1) % corners.length])) return true;
    }
  }
  return false;
}

export function cellTouchesPolyline(cell: Cell, line: Point[], margin: number): boolean {
  if (line.length < 2) return false;
  if (nearestOnPolyline(cell.centroid, line).dist <= margin) return true;
  const ring = closeRing(cell.polygon);
  for (let i = 0; i < cell.polygon.length; i++) {
    const a = cell.polygon[i];
    const b = cell.polygon[(i + 1) % cell.polygon.length];
    if (nearestOnPolyline(a, line).dist <= margin) return true;
    if (polylineCrossesSegment(line, a, b)) return true;
  }
  for (const p of line) {
    if (pointInPolygon(p, cell.polygon) && nearestOnPolyline(p, ring).dist > 0.5) return true;
  }
  return false;
}

export function polylineThroughCellInterior(cell: Cell, line: Point[], eps = 1.5): boolean {
  if (line.length < 2 || cell.polygon.length < 3) return false;
  const ring = closeRing(cell.polygon);
  for (let i = 0; i + 1 < line.length; i++) {
    const mid: Point = [(line[i][0] + line[i + 1][0]) / 2, (line[i][1] + line[i + 1][1]) / 2];
    if (pointInPolygon(mid, cell.polygon) && nearestOnPolyline(mid, ring).dist > eps) return true;
  }
  return false;
}

export function clusterCentroid(ids: number[], byId: Map<number, Cell>): Point {
  let area = 0;
  let x = 0;
  let y = 0;
  for (const id of ids) {
    const cell = byId.get(id);
    if (!cell) continue;
    const a = Math.abs(polygonArea(cell.polygon));
    area += a;
    x += cell.centroid[0] * a;
    y += cell.centroid[1] * a;
  }
  if (area <= 0) {
    const fallback = byId.get(ids[0]);
    return fallback?.centroid ?? [0, 0];
  }
  return [x / area, y / area];
}

export function clusterArea(ids: number[], byId: Map<number, Cell>): number {
  return ids.reduce((sum, id) => sum + Math.abs(polygonArea(byId.get(id)?.polygon ?? [])), 0);
}

export function growCluster(
  seedId: number,
  byId: Map<number, Cell>,
  eligible: (cell: Cell) => boolean,
  done: (ids: number[]) => boolean,
  maxCells = MAX_CIVIC_CELLS
): number[] {
  const seed = byId.get(seedId);
  if (!seed) return [];
  const ids = [seedId];
  const taken = new Set(ids);
  while (!done(ids) && ids.length < maxCells) {
    let best: Cell | null = null;
    let bestKey = Number.POSITIVE_INFINITY;
    for (const id of ids) {
      for (const n of byId.get(id)?.neighbors ?? []) {
        const cell = byId.get(n);
        if (!cell || taken.has(n) || !eligible(cell)) continue;
        const key = dist(cell.centroid, seed.centroid) * 1e6 + cell.id;
        if (key < bestKey) {
          bestKey = key;
          best = cell;
        }
      }
    }
    if (!best) break;
    taken.add(best.id);
    ids.push(best.id);
  }
  return ids;
}

export function placePlazaCluster(
  cells: Cell[],
  urban: Set<number>,
  sea: Set<number>,
  occupied: Set<number>,
  rivers: Point[][],
  extentMeters: number,
  cellSize: number,
  capital: boolean
): { cellIds: number[]; anchor: Point } | null {
  const byId = new Map(cells.map(c => [c.id, c]));
  const side = plazaFootprintMeters(extentMeters);
  const yard = civicYardMeters(extentMeters);
  const targetArea = side * side;
  const margin = Math.max(yard, cellSize * 0.35);
  const wet = (c: Cell): boolean => rivers.some(line => cellTouchesPolyline(c, line, margin));
  const eligible = (c: Cell): boolean => urban.has(c.id) && !sea.has(c.id) && !occupied.has(c.id) && !wet(c);
  const R = Math.max(1, extentMeters * 0.165);
  const inner = cells.filter(c => urban.has(c.id) && Math.hypot(...c.centroid) <= R * 1.7);
  const dry = (inner.length ? inner : cells.filter(c => urban.has(c.id))).filter(eligible);
  const pool = dry.length
    ? dry
    : (inner.length ? inner : cells.filter(c => urban.has(c.id))).filter(
        c => urban.has(c.id) && !sea.has(c.id) && !occupied.has(c.id)
      );
  if (!pool.length) return null;
  const seed = pool.slice().sort((a, b) => {
    const areaRank = Math.sqrt(Math.abs(polygonArea(b.polygon))) - Math.sqrt(Math.abs(polygonArea(a.polygon)));
    return Math.hypot(...a.centroid) - Math.hypot(...b.centroid) || areaRank || a.id - b.id;
  })[0];
  const minCells = capital ? 2 : 1;
  const cellIds = growCluster(
    seed.id,
    byId,
    c => urban.has(c.id) && !sea.has(c.id) && !occupied.has(c.id) && (dry.length ? !wet(c) : true),
    ids => ids.length >= minCells && clusterArea(ids, byId) >= targetArea
  );
  return { cellIds, anchor: clusterCentroid(cellIds, byId) };
}

function streetClearanceMeters(extentMeters: number): number {
  return Math.max(6, civicYardMeters(extentMeters) * 0.75);
}

export function templeHazards(streets: Point[][], rivers: Point[][], extentMeters: number): PolylineHazard[] {
  const street = streetClearanceMeters(extentMeters);
  const water = civicYardMeters(extentMeters);
  return [
    ...streets.filter(line => line.length >= 2).map(points => ({ points, clearance: street })),
    ...rivers.filter(line => line.length >= 2).map(points => ({ points, clearance: water }))
  ];
}

/** Keep only the runs of hazard segments that can matter to a rectangle nudged at most `reach` from `center`. */
function hazardsNear(hazards: PolylineHazard[], center: Point, reach: number): PolylineHazard[] {
  const out: PolylineHazard[] = [];
  for (const hazard of hazards) {
    const radius = reach + hazard.clearance;
    let run: Point[] = [];
    const flush = () => {
      if (run.length >= 2) out.push({ points: run, clearance: hazard.clearance });
      run = [];
    };
    for (let i = 0; i + 1 < hazard.points.length; i++) {
      const a = hazard.points[i];
      const b = hazard.points[i + 1];
      const gapX = Math.max(0, Math.min(a[0], b[0]) - center[0], center[0] - Math.max(a[0], b[0]));
      const gapY = Math.max(0, Math.min(a[1], b[1]) - center[1], center[1] - Math.max(a[1], b[1]));
      if (gapX > radius || gapY > radius) {
        flush();
        continue;
      }
      if (!run.length) run.push(a);
      run.push(b);
    }
    flush();
  }
  return out;
}

export function placeAndClearTempleRect(
  center: Point,
  extentMeters: number,
  guides: Point[][],
  hazards: PolylineHazard[],
  footprint = templeReservationMeters(extentMeters)
): OrientedRect {
  let rect: OrientedRect = {
    center: [center[0], center[1]],
    length: footprint.length,
    width: footprint.width,
    rotation: civicOrientation(center, guides)
  };
  // Two nudges of up to 48 m each, plus the nave's half-diagonal and the 16-sample boundary margin.
  const near = hazardsNear(hazards, center, 96 + Math.hypot(footprint.length, footprint.width) + 16);
  rect = nudgeRectOffPolylines(rect, near);
  rect = { ...rect, rotation: civicOrientation(rect.center, guides) };
  return nudgeRectOffPolylines(rect, near);
}

export function fitsCluster(rect: OrientedRect, cellIds: number[], byId: Map<number, Cell>): boolean {
  const polys = cellIds.map(id => byId.get(id)?.polygon).filter((p): p is Point[] => !!p && p.length >= 3);
  if (!polys.length) return false;
  const samples = orientedRectBoundarySamples(rect, 4);
  samples.push(rect.center);
  return samples.every(p =>
    polys.some(poly => pointInPolygon(p, poly) || nearestOnPolyline(p, closeRing(poly)).dist <= 0.6)
  );
}

/** The whole nave must stay on the mapped land, including concave coastlines. */
export function templeFitsLand(rect: OrientedRect, land: Point[][], water: Point[][]): boolean {
  if (water.some(polygon => polygonHitsOrientedRect(polygon, rect))) return false;
  return [rect.center, ...orientedRectBoundarySamples(rect, 8)].every(point =>
    land.some(polygon => pointInPolygon(point, polygon) || nearestOnPolyline(point, closeRing(polygon)).dist < 0.01)
  );
}

export function placeTempleFootprint(
  cells: Cell[],
  urban: Set<number>,
  occupied: Set<number>,
  plaza: { cellIds: number[]; anchor: Point } | null,
  citadelIds: Set<number>,
  extentMeters: number,
  cellSize: number,
  capital: boolean,
  streets: Point[][],
  rivers: Point[][],
  walls: Point[][] = [],
  sea: Set<number> = new Set()
): { cellIds: number[]; anchor: Point; rotation: number } | null {
  const byId = new Map(cells.map(c => [c.id, c]));
  const plazaIds = new Set(plaza?.cellIds ?? []);
  const plazaAnchor = plaza?.anchor ?? ([0, 0] as Point);
  const yard = civicYardMeters(extentMeters);
  const margin = Math.max(yard, cellSize * 0.35);
  // Cells are tested again by the sort comparator and the growth predicates, so memoize per cell.
  const memoPerCell = (test: (c: Cell) => boolean) => {
    const known = new Map<number, boolean>();
    return (c: Cell): boolean => {
      let value = known.get(c.id);
      if (value === undefined) {
        value = test(c);
        known.set(c.id, value);
      }
      return value;
    };
  };
  const wet = memoPerCell(c => rivers.some(line => cellTouchesPolyline(c, line, margin)));
  const streeted = memoPerCell(c => streets.some(line => polylineThroughCellInterior(c, line)));
  const eligible = (c: Cell): boolean =>
    urban.has(c.id) && !sea.has(c.id) && !occupied.has(c.id) && !plazaIds.has(c.id) && !citadelIds.has(c.id);
  const R = Math.max(1, extentMeters * 0.165);
  const inBand = (c: Cell): boolean => {
    const d = Math.hypot(...c.centroid);
    return d >= R * 0.12 && d <= R * 0.65;
  };
  const dry = cells.filter(c => eligible(c) && !wet(c));
  const dryPool = dry.length ? dry : cells.filter(eligible);
  if (!dryPool.length) return null;

  const plazaRings = [...plazaIds]
    .map(id => byId.get(id)?.polygon)
    .filter((p): p is Point[] => !!p && p.length >= 3)
    .map(closeRing);
  const guides = [...streets.filter(l => l.length >= 2), ...plazaRings];
  const wallHazards = walls.filter(line => line.length >= 2).map(points => ({ points, clearance: yard + 2 }));
  const hazards = [...templeHazards(streets, rivers, extentMeters), ...wallHazards];

  const score = (c: Cell): number => {
    let s = dist(c.centroid, plazaAnchor);
    if (c.neighbors.some(n => citadelIds.has(n))) s += cellSize;
    if (wet(c)) s += cellSize * 8;
    if (streeted(c)) s += cellSize * 4;
    if (c.neighbors.some(n => plazaIds.has(n))) s -= cellSize * 0.6;
    s -= Math.sqrt(Math.abs(polygonArea(c.polygon))) * 0.12;
    return s;
  };

  const scores = new Map(dryPool.map(c => [c.id, score(c)]));
  const ranked = dryPool.slice().sort((a, b) => {
    const inA = inBand(a) ? 0 : 1;
    const inB = inBand(b) ? 0 : 1;
    return inA - inB || scores.get(a.id)! - scores.get(b.id)! || a.id - b.id;
  });
  const minCells = templeCellCount(extentMeters, capital);
  const maxCells = MAX_CIVIC_CELLS;
  const footprint = templeReservationMeters(extentMeters);
  const minArea = footprint.length * footprint.width;
  const land = cells.filter(c => !sea.has(c.id)).map(c => c.polygon);
  const water = cells.filter(c => sea.has(c.id)).map(c => c.polygon);
  const onLand = (rect: OrientedRect): boolean => templeFitsLand(rect, land, water);

  const reach = Math.hypot(footprint.length, footprint.width);
  const clearOfHazards = (rect: OrientedRect): boolean =>
    hazardsNear(hazards, rect.center, reach).every(
      h => orientedRectPolylineDistance(rect, h.points) >= h.clearance - 0.2
    );
  const clears = (rect: OrientedRect, ids: number[]): boolean =>
    clearOfHazards(rect) && fitsCluster(rect, ids, byId) && onLand(rect);
  const completeCluster = (ids: number[]): boolean => {
    if (ids.length < minCells || clusterArea(ids, byId) < minArea) return false;
    const center = clusterCentroid(ids, byId);
    return fitsCluster({ center, ...footprint, rotation: civicOrientation(center, guides) }, ids, byId);
  };

  for (const pick of ranked.slice(0, Math.min(32, ranked.length))) {
    const growEligible = (c: Cell): boolean => eligible(c) && !wet(c) && !streeted(c);
    const fallbackEligible = (c: Cell): boolean => eligible(c) && !wet(c);
    for (const accept of [growEligible, fallbackEligible]) {
      if (!accept(pick)) continue;
      const cellIds = growCluster(pick.id, byId, accept, completeCluster, maxCells);
      if (cellIds.length < minCells) continue;
      const rect = placeAndClearTempleRect(clusterCentroid(cellIds, byId), extentMeters, guides, hazards);
      if (!clears(rect, cellIds)) continue;
      return { cellIds, anchor: rect.center, rotation: rect.rotation };
    }
  }

  for (const pick of ranked) {
    const cellIds = growCluster(pick.id, byId, eligible, completeCluster, maxCells);
    const rect = placeAndClearTempleRect(clusterCentroid(cellIds, byId), extentMeters, guides, hazards);
    if (onLand(rect) && clearOfHazards(rect)) {
      return { cellIds, anchor: rect.center, rotation: rect.rotation };
    }
  }

  const pick = ranked[0];
  const cellIds = growCluster(pick.id, byId, eligible, completeCluster, maxCells);
  const rect = placeAndClearTempleRect(clusterCentroid(cellIds, byId), extentMeters, guides, hazards);
  if (
    !fitsCluster(rect, cellIds, byId) ||
    !onLand(rect) ||
    wallHazards.some(h => orientedRectPolylineDistance(rect, h.points) < h.clearance)
  )
    return null;
  return { cellIds, anchor: rect.center, rotation: rect.rotation };
}

export function templeRectForElement(
  point: Point,
  sizeMeters: number | undefined,
  rotation: number | undefined,
  extentMeters: number,
  type?: TempleType
): OrientedRect {
  return { center: point, ...templeReservationMeters(extentMeters, sizeMeters, type), rotation: rotation ?? 0 };
}

export function polygonHitsTempleYard(polygon: Point[], rect: OrientedRect, yard: number): boolean {
  return polygonHitsOrientedRect(polygon, {
    ...rect,
    length: rect.length + yard * 2,
    width: rect.width + yard * 2
  });
}
