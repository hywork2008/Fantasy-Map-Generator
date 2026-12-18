// River corridors: a saved bed profile and banks, independent of cell elevation.

import { polygonArea } from "@/city-editor/generators/geom";
import { triangularInfillParts } from "@/city-editor/generators/lotGeometry";
import { plotArea, corridor as segmentCorridor, subtractConvex } from "@/city-editor/generators/parcelGeometry";
import { riverRibbonRing } from "@/city-editor/generators/riverRibbonRing";
import type { CityDocument, EdgeFeatureGroup, Point } from "@/city-editor/types/document";
import type { TerrainField, TerrainRiverCorridor } from "@/city-editor/types/terrain";
import { terrainFieldForDocument } from "./build";
import { sampleField } from "./sample";

/** Earth bank outside the water, in metres. Town quays have no slope. */
export const SLOPE_BANK_RUN_METERS = 6;

/** Pad and lot edges stop this far outside a quay, so the wall has a seat. */
const QUAY_SEAT_METERS = 0.4;

const MIN_PIECE_AREA = 4;

export interface RiverCourse {
  sourceId: string;
  points: Point[];
  widthMeters: number;
}

/** Same choice as the height-field carve: surveyed flows, otherwise drawn river groups. */
export function riverCourses(document: CityDocument): RiverCourse[] {
  if (document.riverFlows?.length)
    return document.riverFlows
      .filter(flow => flow.points.length >= 2)
      .map(flow => ({
        sourceId: `flow:${flow.riverId}`,
        points: flow.points.map(point => [point[0], point[1]] as Point),
        widthMeters: flow.widthMeters
      }));
  const courses: RiverCourse[] = [];
  for (const group of document.featureGroups) {
    if (group.kind !== "river") continue;
    const points = group.vertices.flatMap(id => {
      const point = document.mesh.vertices[id]?.point;
      return point ? [[point[0], point[1]] as Point] : [];
    });
    if (points.length >= 2) courses.push({ sourceId: group.id, points, widthMeters: group.style.widthMeters });
  }
  return courses;
}

function bedProfile(field: TerrainField, points: readonly Point[], depth: number): number[] {
  const bed: number[] = [];
  let height = sampleField(field, points[0]) - depth;
  bed.push(height);
  for (let i = 1; i < points.length; i++) {
    const run = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    const ground = sampleField(field, points[i]) - depth;
    height = Math.min(ground, height - Math.max(0.05, run * 0.002));
    bed.push(height);
  }
  return bed;
}

function urban(document: CityDocument, point: Point): boolean {
  const radius =
    document.frame.cityRadiusMeters > 0 ? document.frame.cityRadiusMeters : document.frame.extentMeters * 0.33;
  return Math.hypot(point[0], point[1]) <= radius;
}

/** One corridor per river. The bed falls downstream. A town reach is a quay; the rest is an earth bank. */
export function buildRiverCorridors(document: CityDocument, field: TerrainField): TerrainRiverCorridor[] {
  return riverCourses(document).map(course => {
    const depthMeters = Math.max(1.4, course.widthMeters * 0.1);
    const bedMeters = bedProfile(field, course.points, depthMeters);
    const mid = course.points[Math.floor(course.points.length / 2)];
    const rise = bedMeters.map((bed, index) => sampleField(field, course.points[index]) - bed);
    const quayHeight = Math.max(0.5, rise.reduce((sum, value) => sum + value, 0) / rise.length);
    return {
      kind: "riverCorridor" as const,
      id: `corridor:${course.sourceId}`,
      sourceId: course.sourceId,
      centerline: course.points,
      widthsMeters: course.points.map(() => course.widthMeters),
      bedMeters,
      depthMeters,
      bank: urban(document, mid)
        ? { kind: "quay" as const, heightMeters: quayHeight }
        : { kind: "slope" as const, runMeters: SLOPE_BANK_RUN_METERS }
    };
  });
}

/** Force a saved bed to fall downstream. Structural mistakes are left for validation. */
export function repairRiverBeds(document: CityDocument): void {
  const features = document.terrain?.features;
  if (!features) return;
  for (const feature of features) {
    if (feature.kind !== "riverCorridor") continue;
    for (let i = 1; i < feature.bedMeters.length; i++)
      if (feature.bedMeters[i] > feature.bedMeters[i - 1]) feature.bedMeters[i] = feature.bedMeters[i - 1];
  }
}

function sameLine(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((point, index) => Math.hypot(point[0] - b[index][0], point[1] - b[index][1]) < 0.05);
}

/**
 * Replace corridors whose centre line no longer matches the document.
 * Unchanged lines, widths and depths keep their saved beds and manually edited banks. Returns true when the layer changed.
 */
export function syncRiverCorridors(document: CityDocument, field: TerrainField): boolean {
  if (!document.terrain?.field) return false;
  const previous = document.terrain.features.filter(feature => feature.kind === "riverCorridor");
  const next = buildRiverCorridors(document, field).map(fresh => {
    const kept = previous.find(
      feature =>
        feature.sourceId === fresh.sourceId &&
        sameLine(feature.centerline, fresh.centerline) &&
        feature.widthsMeters.length === fresh.widthsMeters.length &&
        feature.widthsMeters.every((width, index) => Math.abs(width - fresh.widthsMeters[index]) < 0.05) &&
        Math.abs(feature.depthMeters - fresh.depthMeters) < 1e-6
    );
    return kept ?? fresh;
  });
  const changed = next.length !== previous.length || next.some((feature, index) => feature !== previous[index]);
  if (!changed) return false;
  document.terrain.features = [
    ...document.terrain.features.filter(feature => feature.kind !== "riverCorridor"),
    ...next
  ];
  return true;
}

export interface CorridorStation {
  distance: number;
  bed: number;
  depth: number;
  width: number;
  /** Unit normal of the nearest segment, pointing left of the downstream direction. */
  normal: Point;
  /** Point on the centre line. */
  at: Point;
}

const CANDIDATE_CELL_METERS = 12;
const CELL_HALF_DIAG = CANDIDATE_CELL_METERS * Math.SQRT2 * 0.5;
const CELL_DIAG = CANDIDATE_CELL_METERS * Math.SQRT2;
const CHUNK_SIZE = 16;

interface CellEntry {
  minDist: number;
  segments: Int32Array;
}

const EMPTY_CELL: CellEntry = { minDist: Infinity, segments: new Int32Array(0) };

interface CandidateEntry {
  reach: number;
  widest: number;
  count: number;
  chunkCount: number;
  boundMinX: number;
  boundMinY: number;
  boundMaxX: number;
  boundMaxY: number;
  ax: Float64Array;
  ay: Float64Array;
  dx: Float64Array;
  dy: Float64Array;
  invLenSq: Float64Array;
  invLen: Float64Array;
  bed0: Float64Array;
  dBed: Float64Array;
  width0: Float64Array;
  dWidth: Float64Array;
  depth0: Float64Array;
  dDepth: Float64Array;
  cMinX: Float64Array;
  cMinY: Float64Array;
  cMaxX: Float64Array;
  cMaxY: Float64Array;
  cells: Map<number, CellEntry>;
  overflowCells: Map<string, CellEntry>;
}

interface NearestHit {
  segIdx: number;
  t: number;
  distance: number;
  bed: number;
  width: number;
  depth: number;
}

const candidateCells = new WeakMap<TerrainRiverCorridor, CandidateEntry>();

/** The corridor's cached SoA segment arrays, chunk bounds, and cell lookup table. */
function candidateEntry(corridor: TerrainRiverCorridor): CandidateEntry {
  let entry = candidateCells.get(corridor);
  if (!entry) {
    const line = corridor.centerline;
    const count = Math.max(0, line.length - 1);
    const widest = corridor.widthsMeters.length ? Math.max(...corridor.widthsMeters) : 0;
    const reach = widest / 2 + bankReach(corridor) + 1;
    const chunkCount = Math.ceil(count / CHUNK_SIZE);

    const ax = new Float64Array(count);
    const ay = new Float64Array(count);
    const dx = new Float64Array(count);
    const dy = new Float64Array(count);
    const invLenSq = new Float64Array(count);
    const invLen = new Float64Array(count);
    const bed0 = new Float64Array(count);
    const dBed = new Float64Array(count);
    const width0 = new Float64Array(count);
    const dWidth = new Float64Array(count);
    const depth0 = new Float64Array(count);
    const dDepth = new Float64Array(count);
    const cMinX = new Float64Array(chunkCount);
    const cMinY = new Float64Array(chunkCount);
    const cMaxX = new Float64Array(chunkCount);
    const cMaxY = new Float64Array(chunkCount);

    let gMinX = Infinity;
    let gMinY = Infinity;
    let gMaxX = -Infinity;
    let gMaxY = -Infinity;

    for (let ch = 0; ch < chunkCount; ch++) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const start = ch * CHUNK_SIZE;
      const end = Math.min(count, start + CHUNK_SIZE);
      for (let s = start; s < end; s++) {
        const a = line[s];
        const b = line[s + 1];
        const sdx = b[0] - a[0];
        const sdy = b[1] - a[1];
        const lenSq = sdx * sdx + sdy * sdy;
        const len = Math.sqrt(lenSq) || 1;
        ax[s] = a[0];
        ay[s] = a[1];
        dx[s] = sdx;
        dy[s] = sdy;
        invLenSq[s] = lenSq > 0 ? 1 / lenSq : 0;
        invLen[s] = 1 / len;
        bed0[s] = corridor.bedMeters[s];
        dBed[s] = corridor.bedMeters[s + 1] - corridor.bedMeters[s];
        width0[s] = corridor.widthsMeters[s];
        dWidth[s] = corridor.widthsMeters[s + 1] - corridor.widthsMeters[s];
        const d0 = corridor.depthsMeters ? corridor.depthsMeters[s] : corridor.depthMeters;
        const d1 = corridor.depthsMeters ? corridor.depthsMeters[s + 1] : corridor.depthMeters;
        depth0[s] = d0;
        dDepth[s] = d1 - d0;

        const loX = Math.min(a[0], b[0]);
        const hiX = Math.max(a[0], b[0]);
        const loY = Math.min(a[1], b[1]);
        const hiY = Math.max(a[1], b[1]);
        if (loX < minX) minX = loX;
        if (loY < minY) minY = loY;
        if (hiX > maxX) maxX = hiX;
        if (hiY > maxY) maxY = hiY;
      }
      cMinX[ch] = minX;
      cMinY[ch] = minY;
      cMaxX[ch] = maxX;
      cMaxY[ch] = maxY;
      if (minX < gMinX) gMinX = minX;
      if (minY < gMinY) gMinY = minY;
      if (maxX > gMaxX) gMaxX = maxX;
      if (maxY > gMaxY) gMaxY = maxY;
    }

    entry = {
      reach,
      widest,
      count,
      chunkCount,
      boundMinX: gMinX - reach,
      boundMinY: gMinY - reach,
      boundMaxX: gMaxX + reach,
      boundMaxY: gMaxY + reach,
      ax,
      ay,
      dx,
      dy,
      invLenSq,
      invLen,
      bed0,
      dBed,
      width0,
      dWidth,
      depth0,
      dDepth,
      cMinX,
      cMinY,
      cMaxX,
      cMaxY,
      cells: new Map(),
      overflowCells: new Map()
    };
    candidateCells.set(corridor, entry);
  }
  return entry;
}

function getCell(entry: CandidateEntry, cx: number, cy: number): CellEntry {
  const useIntKey = cx >= -32768 && cx <= 32767 && cy >= -32768 && cy <= 32767;
  let intKey = 0;
  let strKey = "";
  let cell: CellEntry | undefined;
  if (useIntKey) {
    intKey = (cx + 32768) * 65536 + (cy + 32768);
    cell = entry.cells.get(intKey);
  } else {
    strKey = `${cx}:${cy}`;
    cell = entry.overflowCells.get(strKey);
  }
  if (cell) return cell;

  const centreX = (cx + 0.5) * CANDIDATE_CELL_METERS;
  const centreY = (cy + 0.5) * CANDIDATE_CELL_METERS;
  const { count, chunkCount, ax, ay, dx, dy, invLenSq, cMinX, cMinY, cMaxX, cMaxY } = entry;

  let nearestSq = Infinity;
  for (let ch = 0; ch < chunkCount; ch++) {
    const bdx = centreX < cMinX[ch] ? cMinX[ch] - centreX : centreX > cMaxX[ch] ? centreX - cMaxX[ch] : 0;
    const bdy = centreY < cMinY[ch] ? cMinY[ch] - centreY : centreY > cMaxY[ch] ? centreY - cMaxY[ch] : 0;
    if (bdx * bdx + bdy * bdy >= nearestSq) continue;
    const start = ch * CHUNK_SIZE;
    const end = Math.min(count, start + CHUNK_SIZE);
    for (let s = start; s < end; s++) {
      const sdx = dx[s];
      const sdy = dy[s];
      const ils = invLenSq[s];
      let t = ils > 0 ? ((centreX - ax[s]) * sdx + (centreY - ay[s]) * sdy) * ils : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const ex = centreX - (ax[s] + sdx * t);
      const ey = centreY - (ay[s] + sdy * t);
      const dSq = ex * ex + ey * ey;
      if (dSq < nearestSq) nearestSq = dSq;
    }
  }

  const nearest = Math.sqrt(nearestSq);
  if (nearest - CELL_HALF_DIAG > entry.reach) {
    if (useIntKey) entry.cells.set(intKey, EMPTY_CELL);
    else entry.overflowCells.set(strKey, EMPTY_CELL);
    return EMPTY_CELL;
  }

  const keepDist = nearest + CELL_DIAG;
  const keepSq = keepDist * keepDist;
  const segList: number[] = [];
  for (let ch = 0; ch < chunkCount; ch++) {
    const bdx = centreX < cMinX[ch] ? cMinX[ch] - centreX : centreX > cMaxX[ch] ? centreX - cMaxX[ch] : 0;
    const bdy = centreY < cMinY[ch] ? cMinY[ch] - centreY : centreY > cMaxY[ch] ? centreY - cMaxY[ch] : 0;
    if (bdx * bdx + bdy * bdy > keepSq) continue;
    const start = ch * CHUNK_SIZE;
    const end = Math.min(count, start + CHUNK_SIZE);
    for (let s = start; s < end; s++) {
      const sdx = dx[s];
      const sdy = dy[s];
      const ils = invLenSq[s];
      let t = ils > 0 ? ((centreX - ax[s]) * sdx + (centreY - ay[s]) * sdy) * ils : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const ex = centreX - (ax[s] + sdx * t);
      const ey = centreY - (ay[s] + sdy * t);
      if (ex * ex + ey * ey <= keepSq) segList.push(s);
    }
  }

  const built: CellEntry = {
    minDist: Math.max(0, nearest - CELL_HALF_DIAG),
    segments: Int32Array.from(segList)
  };
  if (useIntKey) entry.cells.set(intKey, built);
  else entry.overflowCells.set(strKey, built);
  return built;
}

function findNearestCorridor(
  corridor: TerrainRiverCorridor,
  px: number,
  py: number,
  limit: number | undefined,
  out: NearestHit
): boolean {
  if (corridor.centerline.length < 2) return false;
  const entry = candidateEntry(corridor);
  const most = limit !== undefined && limit < entry.reach ? limit : entry.reach;
  if (px < entry.boundMinX || px > entry.boundMaxX || py < entry.boundMinY || py > entry.boundMaxY) return false;

  const cell = getCell(entry, Math.floor(px / CANDIDATE_CELL_METERS), Math.floor(py / CANDIDATE_CELL_METERS));
  const segs = cell.segments;
  if (segs.length === 0 || cell.minDist > most) return false;

  const { ax, ay, dx, dy, invLenSq } = entry;
  let bestSq = Infinity;
  let bestIdx = -1;
  let bestT = 0;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k];
    const sdx = dx[s];
    const sdy = dy[s];
    const ils = invLenSq[s];
    let t = ils > 0 ? ((px - ax[s]) * sdx + (py - ay[s]) * sdy) * ils : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const ex = px - (ax[s] + sdx * t);
    const ey = py - (ay[s] + sdy * t);
    const dSq = ex * ex + ey * ey;
    if (dSq < bestSq) {
      bestSq = dSq;
      bestIdx = s;
      bestT = t;
    }
  }
  if (bestIdx < 0 || bestSq > most * most) return false;

  out.segIdx = bestIdx;
  out.t = bestT;
  out.distance = Math.sqrt(bestSq);
  out.bed = entry.bed0[bestIdx] + entry.dBed[bestIdx] * bestT;
  out.width = entry.width0[bestIdx] + entry.dWidth[bestIdx] * bestT;
  out.depth = entry.depth0[bestIdx] + entry.dDepth[bestIdx] * bestT;
  return true;
}

const stationHit: NearestHit = { segIdx: -1, t: 0, distance: 0, bed: 0, width: 0, depth: 0 };
const groundHit: NearestHit = { segIdx: -1, t: 0, distance: 0, bed: 0, width: 0, depth: 0 };
const waterHit: NearestHit = { segIdx: -1, t: 0, distance: 0, bed: 0, width: 0, depth: 0 };

/** Nearest centre-line station within `limit` metres (by default the corridor's whole reach), else null. Bed and width
 * are interpolated along the segment and do not depend on the lateral offset. */
export function corridorStation(corridor: TerrainRiverCorridor, point: Point, limit?: number): CorridorStation | null {
  if (!findNearestCorridor(corridor, point[0], point[1], limit, stationHit)) return null;
  const entry = candidateEntry(corridor);
  const s = stationHit.segIdx;
  const t = stationHit.t;
  const il = entry.invLen[s];
  return {
    distance: stationHit.distance,
    bed: stationHit.bed,
    depth: stationHit.depth,
    width: stationHit.width,
    normal: [-entry.dy[s] * il, entry.dx[s] * il],
    at: [entry.ax[s] + entry.dx[s] * t, entry.ay[s] + entry.dy[s] * t]
  };
}

/** A levee's level crest beside the water (natural relief). */
const LEVEE_CREST_METERS = 2;

/** Ground height inside the corridor, or null outside its banks. Slope banks blend; a quay is vertical. */
export function corridorGround(corridor: TerrainRiverCorridor, natural: number, point: Point): number | null {
  if (!findNearestCorridor(corridor, point[0], point[1], undefined, groundHit)) return null;
  const half = groundHit.width / 2;
  const reach = corridor.bank.kind === "slope" ? corridor.bank.runMeters : 0;
  if (groundHit.distance > half + reach) return null;
  if (groundHit.distance <= half || reach <= 0) return groundHit.bed;
  const lip = corridor.bank.kind === "slope" ? corridor.bank.lipMeters : undefined,
    edge = groundHit.bed + (lip ?? 0),
    out = groundHit.distance - half;
  // Where the land beside lies lower than the bank's edge (a river along a slope rather than down it), the bank is a
  // levee: level for LEVEE_CREST_METERS, then down to the land at 1:2, so the water stays within its banks.
  if (lip !== undefined && natural < edge)
    return out <= LEVEE_CREST_METERS ? edge : Math.max(natural, edge - (out - LEVEE_CREST_METERS) / 2);
  return edge + (out / reach) * (natural - edge);
}

/** Absolute water surface where the point is inside the water width. Constant across that width. */
export function corridorWaterAt(corridors: readonly TerrainRiverCorridor[], point: Point): number | null {
  let level: number | null = null;
  for (const corridor of corridors) {
    if (!findNearestCorridor(corridor, point[0], point[1], candidateEntry(corridor).widest / 2 + 0.05, waterHit))
      continue;
    if (waterHit.distance > waterHit.width / 2 + 0.05) continue;
    const surface = waterHit.bed + waterHit.depth;
    level = level === null ? surface : Math.min(level, surface);
  }
  return level;
}

export function bankReach(corridor: TerrainRiverCorridor): number {
  return corridor.bank.kind === "slope" ? corridor.bank.runMeters : QUAY_SEAT_METERS;
}

/** Rings covering the water and its bank. A bent centre line may need one ring per segment. */
export function corridorRings(corridor: TerrainRiverCorridor): Point[][] {
  const width = Math.max(...corridor.widthsMeters) + bankReach(corridor) * 2;
  const ring = riverRibbonRing(corridor.centerline, width);
  if (ring && ring.length >= 3) return [ring];
  const pieces: Point[][] = [];
  for (let i = 1; i < corridor.centerline.length; i++) {
    const band = segmentCorridor(corridor.centerline[i - 1], corridor.centerline[i], width);
    if (band.length >= 3) pieces.push(band);
  }
  return pieces;
}

/** Closed ring covering the water and its bank. Null when the centre line cannot be offset as one ring. */
export function corridorFootprint(corridor: TerrainRiverCorridor): Point[] | null {
  const rings = corridorRings(corridor);
  return rings.length === 1 ? rings[0] : null;
}

/** Road ribbons as convex bands, so a pad can be cut back from the street. */
export function roadBands(document: CityDocument): Point[][] {
  const bands: Point[][] = [];
  for (const group of document.featureGroups) {
    if (group.kind === "river") continue;
    const road = group as EdgeFeatureGroup;
    if (road.kind !== "road") continue;
    for (const segment of road.segments) {
      const edge = document.mesh.edges[segment.edgeId];
      const a = edge ? document.mesh.vertices[edge.a]?.point : undefined;
      const b = edge ? document.mesh.vertices[edge.b]?.point : undefined;
      if (!a || !b) continue;
      const band = segmentCorridor(a, b, road.style.widthMeters);
      if (band.length >= 3) bands.push(band);
    }
  }
  return bands;
}

/** Largest remaining piece after cutting corridors and other convex clips out of a ring. */
export function clipRing(subject: readonly Point[], clips: readonly Point[][]): Point[] | null {
  const pieces = clipPieces(subject, clips).filter(piece => Math.abs(polygonArea(piece)) >= MIN_PIECE_AREA);
  if (!pieces.length) return null;
  pieces.sort((a, b) => plotArea(b) - plotArea(a));
  return pieces[0];
}

/** Every remaining piece of `subject` outside the clips. */
export function clipPieces(subject: readonly Point[], clips: readonly Point[][]): Point[][] {
  let pieces = triangularInfillParts([...subject]);
  if (!pieces.length && subject.length >= 3) pieces = [[...subject]];
  for (const clip of clips) {
    if (clip.length < 3) continue;
    const cutters = triangularInfillParts(clip);
    const parts = cutters.length ? cutters : [clip];
    for (const cutter of parts)
      pieces = pieces.flatMap(piece => (piece.length >= 3 ? subtractConvex(piece, cutter, 0.05) : []));
  }
  return pieces.filter(piece => piece.length >= 3 && plotArea(piece) >= 0.05);
}

/** Rebuild corridors after a river edit. Unchanged lines, widths and depths keep their saved beds and banks. */
export function refreshRiverCorridors(document: CityDocument): void {
  if (!document.terrain?.field) return;
  const field = terrainFieldForDocument(document);
  if (field) syncRiverCorridors(document, field);
}

/** Offset a polyline to one side. `distance` is positive to the left of travel. */
export function offsetPolyline(points: readonly Point[], distance: number): Point[] {
  if (points.length < 2 || distance === 0) return points.map(point => [point[0], point[1]]);
  const normals: Point[] = [];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    const length = Math.hypot(dx, dy) || 1;
    normals.push([-dy / length, dx / length]);
  }
  return points.map((point, index) => {
    const normal =
      index === 0
        ? normals[0]
        : index === points.length - 1
          ? normals[normals.length - 1]
          : [normals[index - 1][0] + normals[index][0], normals[index - 1][1] + normals[index][1]];
    const length = Math.hypot(normal[0], normal[1]) || 1;
    return [point[0] + (normal[0] / length) * distance, point[1] + (normal[1] / length) * distance] as Point;
  });
}
