import { polygonCentroid } from "@/city-editor/generators/geom";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { CART_GRADE } from "@/city-editor/generators/vector/generation/reliefRoutes";
import { vectorTownExtent } from "@/city-editor/generators/vector/generation/townExtent";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorGroundNow, vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** Quantitative terrain, stronghold-site, and approach-road metrics for CE meshless forts (Phase T0). */
export interface FortTerrainMetrics {
  hasRelief: boolean;
  partKinds: string[];
  reliefJsonChars: number;
  spanMeters: number;
  minElevationMeters: number;
  maxElevationMeters: number;
  totalReliefMeters: number;
  elevationStdMeters: number;
  castlePresent: boolean;
  castleCenter: Point;
  summitMeanMeters: number;
  summitReliefMeters: number;
  prominenceMeters: number;
  defensibleArcShare: number;
  steepArcShare: number;
  aspectEntropy: number;
  slopedCellShare: number;
  steepCellShare: number;
  valleyDensity: number;
  ridgeCellShare: number;
  localPeakCount: number;
  approachPresent: boolean;
  approachLengthMeters: number;
  approachMaxGrade: number;
  approachMeanGrade: number;
  withinCartGrade: boolean;
}

export interface TerrainFieldSampleOptions {
  castleCenter?: Point;
  castleRing?: Point[];
  nonRiverWater?: VectorPolygon[];
  gridSize?: number;
}

export type TerrainFieldMetrics = Omit<
  FortTerrainMetrics,
  | "hasRelief"
  | "partKinds"
  | "reliefJsonChars"
  | "castlePresent"
  | "approachPresent"
  | "approachLengthMeters"
  | "approachMaxGrade"
  | "approachMeanGrade"
  | "withinCartGrade"
>;

function rayRingExitRadius(ring: Point[], origin: Point, dir: Point): number | undefined {
  let best: number | undefined;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const denom = dir[0] * ey - dir[1] * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const wx = a[0] - origin[0];
    const wy = a[1] - origin[1];
    const t = (wx * ey - wy * ex) / denom;
    const s = (wx * dir[1] - wy * dir[0]) / denom;
    if (t > 1e-6 && s >= 0 && s <= 1 && (best === undefined || t < best)) best = t;
  }
  return best;
}

/**
 * Sample terrain roughness, aspect entropy, D8 valley density, ridge share, peak count, and local stronghold
 * defensibility from an elevation callback over a square domain of `spanMeters` around `center`.
 */
export function sampleTerrainFieldMetrics(
  heightAt: (p: Point) => number,
  center: Point,
  spanMeters: number,
  options: TerrainFieldSampleOptions = {}
): TerrainFieldMetrics {
  const n = Math.max(9, Math.round(options.gridSize ?? 41));
  const count = n * n;
  const safeSpan = Math.max(80, spanMeters);
  const step = safeSpan / (n - 1);
  const minX = center[0] - safeSpan / 2;
  const minY = center[1] - safeSpan / 2;

  const elev = new Float64Array(count);
  let minE = Infinity;
  let maxE = -Infinity;
  let sumE = 0;
  for (let r = 0; r < n; r++) {
    const y = minY + r * step;
    for (let c = 0; c < n; c++) {
      const x = minX + c * step;
      const h = heightAt([x, y]);
      const idx = r * n + c;
      elev[idx] = h;
      if (h < minE) minE = h;
      if (h > maxE) maxE = h;
      sumE += h;
    }
  }
  const meanE = sumE / count;
  let varSum = 0;
  for (let i = 0; i < count; i++) {
    const d = elev[i] - meanE;
    varSum += d * d;
  }
  const elevationStdMeters = Math.sqrt(varSum / count);

  const aspectBins = new Float64Array(8);
  let interiorCount = 0;
  let slopedCells = 0;
  let steepCells = 0;
  let ridgeCells = 0;
  const rawPeaks: { idx: number; x: number; y: number; h: number }[] = [];

  for (let r = 1; r < n - 1; r++) {
    for (let c = 1; c < n - 1; c++) {
      interiorCount++;
      const idx = r * n + c;
      const h = elev[idx];
      const dzdx = (elev[idx + 1] - elev[idx - 1]) / (2 * step);
      const dzdy = (elev[(r + 1) * n + c] - elev[(r - 1) * n + c]) / (2 * step);
      const slope = Math.hypot(dzdx, dzdy);
      if (slope >= 0.03) {
        slopedCells++;
        const ang = (Math.atan2(-dzdy, -dzdx) + Math.PI * 2) % (Math.PI * 2);
        const bin = Math.floor(ang / (Math.PI / 4)) % 8;
        aspectBins[bin]++;
      }
      if (slope >= 0.28) steepCells++;

      let nbSum = 0;
      let nbMin = Infinity;
      let nbMax = -Infinity;
      let isMax = true;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nh = elev[(r + dr) * n + (c + dc)];
          nbSum += nh;
          if (nh < nbMin) nbMin = nh;
          if (nh > nbMax) nbMax = nh;
          if (nh > h) isMax = false;
        }
      }
      const nbMean = nbSum / 8;
      if (h - nbMean >= 0.4 && nbMax - nbMin >= 0.5) ridgeCells++;
      if (isMax && h - nbMean > 0.05) {
        const px = minX + c * step;
        const py = minY + r * step;
        let ringSum = 0;
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          ringSum += heightAt([px + Math.cos(a) * 60, py + Math.sin(a) * 60]);
        }
        if (h - ringSum / 8 >= 3.0) rawPeaks.push({ idx, x: px, y: py, h });
      }
    }
  }

  rawPeaks.sort((a, b) => b.h - a.h);
  const peaks: typeof rawPeaks = [];
  for (const p of rawPeaks) {
    if (peaks.every(q => Math.hypot(p.x - q.x, p.y - q.y) >= 45)) peaks.push(p);
  }

  let aspectEntropy = 0;
  if (slopedCells > 0) {
    let hEnt = 0;
    for (let b = 0; b < 8; b++) {
      if (aspectBins[b] <= 0) continue;
      const p = aspectBins[b] / slopedCells;
      hEnt -= p * Math.log(p);
    }
    aspectEntropy = hEnt / Math.log(8);
  }

  // D8 steepest-descent flow accumulation for valley density.
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => elev[b] - elev[a]);
  const flow = new Float64Array(count).fill(1);
  const maxUp = Float64Array.from(elev);
  for (const idx of order) {
    const r = Math.floor(idx / n);
    const c = idx % n;
    const h = elev[idx];
    let bestNb = -1;
    let bestScore = 0;
    for (let dr = -1; dr <= 1; dr++) {
      const nr = r + dr;
      if (nr < 0 || nr >= n) continue;
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nc = c + dc;
        if (nc < 0 || nc >= n) continue;
        const nb = nr * n + nc;
        const drop = h - elev[nb];
        if (drop <= 1e-6) continue;
        const distFactor = dr !== 0 && dc !== 0 ? Math.SQRT2 : 1;
        const slope = drop / distFactor;
        if (slope > bestScore) {
          bestScore = slope;
          bestNb = nb;
        }
      }
    }
    if (bestNb >= 0) {
      flow[bestNb] += flow[idx];
      if (maxUp[idx] > maxUp[bestNb]) maxUp[bestNb] = maxUp[idx];
    }
  }
  const flowThreshold = Math.max(8, Math.floor(count * 0.015));
  let valleyCells = 0;
  for (let i = 0; i < count; i++) {
    if (flow[i] >= flowThreshold && maxUp[i] - elev[i] >= 0.5) valleyCells++;
  }

  // Stronghold summit, prominence, and 16-bearing defensible arc share around castleCenter.
  const castleCenter = options.castleCenter ?? center;
  const castleRing = options.castleRing;
  const summitSamples: number[] = [];
  if (castleRing && castleRing.length >= 3) {
    summitSamples.push(heightAt(castleCenter));
    for (const p of castleRing) summitSamples.push(heightAt(p));
  } else {
    summitSamples.push(heightAt(castleCenter));
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      summitSamples.push(heightAt([castleCenter[0] + Math.cos(a) * 25, castleCenter[1] + Math.sin(a) * 25]));
    }
  }
  const summitMin = Math.min(...summitSamples);
  const summitMax = Math.max(...summitSamples);
  const summitMeanMeters = summitSamples.reduce((s, v) => s + v, 0) / summitSamples.length;
  const summitReliefMeters = summitMax - summitMin;

  let ringSum = 0;
  let ringSamples = 0;
  for (const radius of [60, 120, 180]) {
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 12;
      ringSum += heightAt([castleCenter[0] + Math.cos(a) * radius, castleCenter[1] + Math.sin(a) * radius]);
      ringSamples++;
    }
  }
  const ringMeanMeters = ringSum / ringSamples;
  const prominenceMeters = summitMeanMeters - ringMeanMeters;

  const nonRiverWater = options.nonRiverWater ?? [];
  let defensibleArcs = 0;
  let steepArcs = 0;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    const dir: Point = [Math.cos(a), Math.sin(a)];
    const rawEdge = castleRing && castleRing.length >= 3 ? rayRingExitRadius(castleRing, castleCenter, dir) : undefined;
    const edgeDist = rawEdge !== undefined ? Math.min(110, Math.max(15, rawEdge)) : 25;
    let steep = false;
    let deepOrWater = false;
    for (const r of [
      Math.max(35, edgeDist + 10),
      Math.max(55, edgeDist + 25),
      Math.max(75, edgeDist + 40),
      Math.max(90, edgeDist + 55)
    ]) {
      const pt: Point = [castleCenter[0] + dir[0] * r, castleCenter[1] + dir[1] * r];
      if (nonRiverWater.length > 0 && containsRegion(nonRiverWater, pt)) {
        deepOrWater = true;
      }
      const drop = summitMeanMeters - heightAt(pt);
      const grade = drop / Math.max(12, r - edgeDist);
      if (grade >= 0.28) steep = true;
      if (drop >= 10) deepOrWater = true;
    }
    if (steep) steepArcs++;
    if (steep || deepOrWater) defensibleArcs++;
  }

  return {
    spanMeters: safeSpan,
    minElevationMeters: minE,
    maxElevationMeters: maxE,
    totalReliefMeters: maxE - minE,
    elevationStdMeters,
    castleCenter,
    summitMeanMeters,
    summitReliefMeters,
    prominenceMeters,
    defensibleArcShare: defensibleArcs / 16,
    steepArcShare: steepArcs / 16,
    aspectEntropy,
    slopedCellShare: interiorCount > 0 ? slopedCells / interiorCount : 0,
    steepCellShare: interiorCount > 0 ? steepCells / interiorCount : 0,
    valleyDensity: valleyCells / count,
    ridgeCellShare: interiorCount > 0 ? ridgeCells / interiorCount : 0,
    localPeakCount: peaks.length
  };
}

/** Measure baseline terrain, stronghold, and approach-road metrics on a generated vector fort document. */
export function evaluateFortTerrainMetrics(doc: VectorCityDocument): FortTerrainMetrics {
  const relief = doc.environment?.relief;
  const hasRelief = !!relief && (relief.parts.length > 0 || relief.earthworks.length > 0);
  const partKinds = relief ? relief.parts.map(p => p.kind) : [];
  const reliefJsonChars = relief ? JSON.stringify(relief).length : 0;
  const heightAt = hasRelief ? vectorTerrain(doc).heightAt : () => 0;

  const castleFeature = doc.environment?.features[CASTLE_FEATURE_ID];
  const curtainPath = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  const castleRing = curtainPath
    ? samplePath(curtainPath).map(s => s.point)
    : castleFeature?.boundary.outer.length
      ? castleFeature.boundary.outer
      : undefined;
  const castleCenter =
    castleRing && castleRing.length >= 3 ? polygonCentroid(castleRing) : (doc.site?.center ?? [0, 0]);
  const nonRiverWater = (doc.site?.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons);
  const spanMeters = Math.max(800, Math.min(vectorTownExtent(doc) * 1.25, doc.frame.extentMeters));

  const field = sampleTerrainFieldMetrics(heightAt, doc.site?.center ?? [0, 0], spanMeters, {
    castleCenter,
    ...(castleRing ? { castleRing } : {}),
    nonRiverWater
  });

  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  let approachLengthMeters = 0;
  let approachMaxGrade = 0;
  let approachMeanGrade = 0;
  if (approach) {
    const samples = samplePath(approach);
    let weightedAbsGrade = 0;
    if (samples.length >= 2) {
      let anchorPt = samples[0].point;
      let anchorDist = samples[0].distance;
      let anchorH = heightAt(anchorPt);
      for (let i = 1; i < samples.length; i++) {
        const pt = samples[i].point;
        const d = samples[i].distance;
        const seg = d - anchorDist;
        if (seg >= 2 || i === samples.length - 1) {
          if (seg > 0.25) {
            const h = heightAt(pt);
            const g = Math.abs(h - anchorH) / seg;
            if (g > approachMaxGrade) approachMaxGrade = g;
            weightedAbsGrade += Math.abs(h - anchorH);
            anchorPt = pt;
            anchorDist = d;
            anchorH = h;
          }
        }
      }
      approachLengthMeters = samples.at(-1)!.distance;
      if (approachLengthMeters > 1e-6) approachMeanGrade = weightedAbsGrade / approachLengthMeters;
    }
  }

  return {
    hasRelief,
    partKinds,
    reliefJsonChars,
    castlePresent: !!castleFeature,
    approachPresent: !!approach,
    approachLengthMeters,
    approachMaxGrade,
    approachMeanGrade,
    withinCartGrade: !approach || approachMaxGrade <= CART_GRADE * 1.15,
    ...field
  };
}

/** Grade above which a probe step counts as cliff (60°) in the steep-stronghold metrics (H0, steep-stronghold-relief §12). */
const CLIFF_GRADE = Math.tan((60 * Math.PI) / 180);
/** Grade above which a probe step counts as steep ground (45°). */
const STEEP_GRADE = 1;
/** Pack-animal track grade used only to bucket the approach in the H0 metrics; routing adopts it in H4 (§8.1). */
const MULE_GRADE_PROBE = 0.18;
/** Cart grade with the tolerance `withinCartGrade` already allows. */
const CART_GRADE_PROBE = CART_GRADE * 1.15;

/** Height and steepness of the stronghold against its foot hub (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §3.2, §12). */
export interface StrongholdReliefMetrics {
  /** Mean summit elevation minus the ground at the foot hub (`doc.site.center`). */
  castleRiseMeters: number;
  castleHubDistanceMeters: number;
  /** Tallest continuous drop steeper than 60° on any of 32 rays out from the castle edge. */
  maxCliffMeters: number;
  /** Tallest continuous drop steeper than 45° on the same rays. */
  maxSteepDropMeters: number;
  /** Share of rays carrying a cliff (60°) at least 8 m tall within 200 m of the castle edge. */
  cliffArcShare: number;
  /** Area share steeper than 45° / 60° within `radiusMeters` of the castle centre. */
  steepShare45: number;
  steepShare60: number;
  radiusMeters: number;
}

export interface StrongholdReliefSampleOptions {
  castleRing?: Point[];
  radiusMeters?: number;
  /** Raster spacing of the area shares (m). */
  stepMeters?: number;
}

/** Measure the stronghold rise over its hub, its cliffs along 32 rays, and the steep area share around it. */
export function sampleStrongholdReliefMetrics(
  heightAt: (p: Point) => number,
  castleCenter: Point,
  hub: Point,
  options: StrongholdReliefSampleOptions = {}
): StrongholdReliefMetrics {
  const ring = options.castleRing && options.castleRing.length >= 3 ? options.castleRing : undefined;
  const summit = [heightAt(castleCenter), ...(ring ?? []).map(p => heightAt(p))];
  const summitMean = summit.reduce((s, v) => s + v, 0) / summit.length;

  const RAYS = 32;
  const REACH = 200;
  let maxCliff = 0;
  let maxSteep = 0;
  let cliffRays = 0;
  for (let k = 0; k < RAYS; k++) {
    const a = (k * Math.PI * 2) / RAYS;
    const dir: Point = [Math.cos(a), Math.sin(a)];
    const edge = ring ? (rayRingExitRadius(ring, castleCenter, dir) ?? 25) : 25;
    const start = Math.max(0, edge - 10);
    let prev = heightAt([castleCenter[0] + dir[0] * start, castleCenter[1] + dir[1] * start]);
    let cliffRun = 0;
    let steepRun = 0;
    let rayCliff = 0;
    for (let s = start + 1; s <= edge + REACH; s++) {
      const h = heightAt([castleCenter[0] + dir[0] * s, castleCenter[1] + dir[1] * s]);
      const drop = prev - h;
      cliffRun = drop >= CLIFF_GRADE ? cliffRun + drop : 0;
      steepRun = drop >= STEEP_GRADE ? steepRun + drop : 0;
      rayCliff = Math.max(rayCliff, cliffRun);
      maxSteep = Math.max(maxSteep, steepRun);
      prev = h;
    }
    maxCliff = Math.max(maxCliff, rayCliff);
    if (rayCliff >= 8) cliffRays++;
  }

  const radius = Math.max(20, options.radiusMeters ?? 300);
  const step = Math.max(1, options.stepMeters ?? 3);
  const n = Math.floor((radius * 2) / step) + 1;
  const elev = new Float64Array(n * n);
  const x0 = castleCenter[0] - radius;
  const y0 = castleCenter[1] - radius;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) elev[r * n + c] = heightAt([x0 + c * step, y0 + r * step]);
  let inside = 0;
  let over45 = 0;
  let over60 = 0;
  for (let r = 1; r < n - 1; r++)
    for (let c = 1; c < n - 1; c++) {
      if (Math.hypot(x0 + c * step - castleCenter[0], y0 + r * step - castleCenter[1]) > radius) continue;
      const i = r * n + c;
      const grade = Math.hypot(elev[i + 1] - elev[i - 1], elev[i + n] - elev[i - n]) / (2 * step);
      inside++;
      if (grade >= STEEP_GRADE) over45++;
      if (grade >= CLIFF_GRADE) over60++;
    }

  return {
    castleRiseMeters: summitMean - heightAt(hub),
    castleHubDistanceMeters: Math.hypot(castleCenter[0] - hub[0], castleCenter[1] - hub[1]),
    maxCliffMeters: maxCliff,
    maxSteepDropMeters: maxSteep,
    cliffArcShare: cliffRays / RAYS,
    steepShare45: inside ? over45 / inside : 0,
    steepShare60: inside ? over60 / inside : 0,
    radiusMeters: radius
  };
}

/**
 * Share of 32 bearings out of the brow that fall 20 m or more over their first 20 m (45°): the sides no one walks up
 * (`guardedArcShare`, docs/plan/ce-meshless-fort-steep-stronghold-relief.md §19 decided 1). `defensibleArcShare`
 * saturates on a tall stronghold (a 10 m drop within 90 m holds even on the way up), so this reads the guarded sides
 * where it cannot.
 */
export function guardedArcShare(brow: readonly Point[], center: Point, heightAt: (p: Point) => number): number {
  const RAYS = 32,
    region = [{ outer: [...brow], holes: [] }];
  let guarded = 0;
  for (let k = 0; k < RAYS; k++) {
    const a = (k * Math.PI * 2) / RAYS,
      dir: Point = [Math.cos(a), Math.sin(a)];
    let edge = 0;
    while (edge < 400 && containsRegion(region, [center[0] + dir[0] * edge, center[1] + dir[1] * edge])) edge++;
    const at = (d: number) => heightAt([center[0] + dir[0] * d, center[1] + dir[1] * d]);
    if (at(edge) - at(edge + 20) >= 20) guarded++;
  }
  return guarded / RAYS;
}

/** Lengths of the castle approach by the grade class a road of that steepness needs (§8.1). */
export interface AccessRouteMetrics {
  accessRouteLengthMeters: number;
  cartMeters: number;
  muleMeters: number;
  stairMeters: number;
}

/** Bucket a sampled line into cart (≤ 11.5%), mule-track (≤ 18%) and stair lengths by its grade every ~2 m. */
export function accessRouteMetrics(line: readonly Point[], heightAt: (p: Point) => number): AccessRouteMetrics {
  const out: AccessRouteMetrics = { accessRouteLengthMeters: 0, cartMeters: 0, muleMeters: 0, stairMeters: 0 };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(length / 2));
    let prev = heightAt(a);
    for (let s = 1; s <= steps; s++) {
      const h = heightAt([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
      const run = length / steps;
      const grade = run > 1e-9 ? Math.abs(h - prev) / run : 0;
      out.accessRouteLengthMeters += run;
      if (grade <= CART_GRADE_PROBE) out.cartMeters += run;
      else if (grade <= MULE_GRADE_PROBE) out.muleMeters += run;
      else out.stairMeters += run;
      prev = h;
    }
  }
  return out;
}

/**
 * The steep-stronghold metrics of a generated fort document (H0 baseline). Rise, cliffs and steep shares read the
 * finished ground without the earthworks (no platform, ditch or mound), so a dug ditch is not counted as a cliff;
 * `maxCliffWithEarthworksMeters` and the approach read the finished ground with them.
 */
export function evaluateStrongholdReliefMetrics(
  doc: VectorCityDocument
): StrongholdReliefMetrics & AccessRouteMetrics & { maxCliffWithEarthworksMeters: number } {
  const relief = doc.environment?.relief;
  const hasRelief = !!relief && (relief.parts.length > 0 || relief.earthworks.length > 0);
  const heightAt = hasRelief ? vectorTerrain(doc).heightAt : () => 0;
  // The finished ground (rivers' valleys and the shore included) without the earthworks.
  const naturalAt =
    relief && doc.environment
      ? vectorGroundNow({ ...doc, environment: { ...doc.environment, relief: { ...relief, earthworks: [] } } })
      : heightAt;
  const curtainPath = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  const castleFeature = doc.environment?.features[CASTLE_FEATURE_ID];
  const castleRing = curtainPath
    ? samplePath(curtainPath).map(s => s.point)
    : castleFeature?.boundary.outer.length
      ? castleFeature.boundary.outer
      : undefined;
  const hub = doc.site?.center ?? [0, 0];
  const castleCenter = castleRing && castleRing.length >= 3 ? polygonCentroid(castleRing) : hub;
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  const ringOption = castleRing ? { castleRing } : {};
  return {
    ...sampleStrongholdReliefMetrics(naturalAt, castleCenter, hub, ringOption),
    maxCliffWithEarthworksMeters: sampleStrongholdReliefMetrics(heightAt, castleCenter, hub, {
      ...ringOption,
      radiusMeters: 20
    }).maxCliffMeters,
    ...accessRouteMetrics(approach ? samplePath(approach).map(s => s.point) : [], heightAt)
  };
}
