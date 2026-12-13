import { segmentsIntersect } from "@/city-editor/generators/geom";
import { fortRidgeBearing } from "@/city-editor/generators/vector/generation/fortCurtain";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import type { FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorRelief } from "@/city-editor/types/vector/relief";
import { FORT_FINE_GRID_SIZE } from "./fortTerrain";

/** Minimum horizontal clearance (m) from non-river water edges (leaves safety margin above CS 2.0 m rule). */
export const FORT_STRONGHOLD_WATER_CLEARANCE_METERS = 6;

export interface FortStrongholdCandidate {
  point: Point;
  elevationMeters: number;
  prominenceMeters: number;
  internalRangeMeters: number;
  defensibleArcShare: number;
  bestApproachAngle: number;
  ridgeBearing?: number;
  commandScore: number;
  score: number;
}

export interface FortStrongholdSiteInput {
  heightAt: (p: Point) => number;
  center: Point;
  townExtentMeters: number;
  fortRadiusMeters: number;
  archetype?: FortTerrainArchetype;
  isMultiWard?: boolean;
  isMotte?: boolean;
  seaPolygons?: readonly VectorPolygon[];
  riverLines?: readonly Point[][];
  mustKeepSameBank?: boolean;
  minHubDistanceMeters?: number;
  maxSearchRadiusMeters?: number;
  stepMeters?: number;
  frameHalfMeters?: number;
}

export interface FortStrongholdSiteResult {
  best?: FortStrongholdCandidate;
  candidates: FortStrongholdCandidate[];
}

const DIRECTIONS_16 = 16;

function minDistanceToPolyline(p: Point, lines: readonly Point[][]): number {
  let best = Infinity;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const d = pointSegmentDistance(p, line[i - 1], line[i]);
      if (d < best) best = d;
    }
  }
  return best;
}

function minDistanceToPolygons(p: Point, polygons: readonly VectorPolygon[]): number {
  let best = Infinity;
  for (const poly of polygons) {
    for (const ring of [poly.outer, ...poly.holes]) {
      for (let i = 0; i < ring.length; i++) {
        const d = pointSegmentDistance(p, ring[i], ring[(i + 1) % ring.length]);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

function crossesRiver(a: Point, b: Point, riverLines: readonly Point[][]): boolean {
  for (const line of riverLines) {
    for (let i = 1; i < line.length; i++) {
      if (segmentsIntersect(a, b, line[i - 1], line[i])) return true;
    }
  }
  return false;
}

function angularDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/** Whether a document already carries broad CE stronghold terrain lattices (at least 65x65 fine grid). */
export function hasFortStrongholdRelief(doc: Pick<VectorCityDocument, "environment">): boolean {
  const parts = doc.environment?.relief?.parts;
  if (!parts?.length) return false;
  return parts.some(p => p.kind === "lattice" && p.columns >= FORT_FINE_GRID_SIZE && p.rows >= FORT_FINE_GRID_SIZE);
}

/** Translate every lattice `origin`, preset `center` and rock mass in `relief` by `shift`. */
export function shiftFortRelief(relief: VectorRelief, shift: Point): VectorRelief {
  if (Math.abs(shift[0]) < 1e-9 && Math.abs(shift[1]) < 1e-9) return relief;
  return {
    ...relief,
    parts: relief.parts.map(part => {
      if (part.kind === "lattice") {
        return {
          ...part,
          origin: [part.origin[0] + shift[0], part.origin[1] + shift[1]]
        };
      }
      if (part.kind === "preset") {
        return {
          ...part,
          center: [part.center[0] + shift[0], part.center[1] + shift[1]]
        };
      }
      if (part.kind === "rock-mass") {
        const move = (p: Point): Point => [p[0] + shift[0], p[1] + shift[1]];
        return {
          ...part,
          brow: part.brow.map(move),
          ...(part.terraces ? { terraces: part.terraces.map(t => ({ ...t, brow: t.brow.map(move) })) } : {}),
          ...(part.access ? { access: part.access.map(a => ({ ...a, line: a.line.map(move) })) } : {})
        };
      }
      return part;
    })
  };
}

/**
 * Evaluate candidate stronghold sites across the broad terrain using §5.2 hard constraints
 * (water clearance, summit flatness, cart approach feasibility) and weighted scoring.
 */
export function evaluateFortStrongholdSite(input: FortStrongholdSiteInput): FortStrongholdSiteResult {
  const { heightAt, center, townExtentMeters, fortRadiusMeters } = input;
  const maxSearch = Math.max(0, input.maxSearchRadiusMeters ?? Math.min(townExtentMeters * 0.35, 320));
  const step = Math.max(12, input.stepMeters ?? 22);
  const minHubDist = Math.max(0, input.minHubDistanceMeters ?? 0);
  const sea = input.seaPolygons ?? [];
  const rivers = input.riverLines ?? [];
  const riverClear = fortRadiusMeters + FORT_STRONGHOLD_WATER_CLEARANCE_METERS;
  const seaList = sea as VectorPolygon[];
  const lowlandPref = input.archetype === "lowland-moated" || !!input.isMotte;
  // Steep peaks and crag crests naturally drop 10-18 m across a fort's radius (leveled by the castle's platform/crag),
  // so allow sharper summits for upland archetypes instead of forcing forts onto broad gentle hills.
  const maxInternalRange = lowlandPref ? (input.isMultiWard ? 12 : 8) : input.isMultiWard ? 22 : 16;

  const halfGrid = Math.max(0, Math.ceil(maxSearch / step));
  const cols = halfGrid * 2 + 1;
  const stage1Elev = new Float32Array(cols * cols);
  const stage1Valid = new Uint8Array(cols * cols);

  const inFrame = (pt: Point) => {
    if (input.frameHalfMeters === undefined) return true;
    const limit = input.frameHalfMeters - fortRadiusMeters - 20;
    return Math.abs(pt[0]) <= limit && Math.abs(pt[1]) <= limit;
  };

  for (let r = 0; r < cols; r++) {
    const dy = (r - halfGrid) * step;
    for (let c = 0; c < cols; c++) {
      const dx = (c - halfGrid) * step;
      const idx = r * cols + c;
      const dist = Math.hypot(dx, dy);
      const pt: Point = [center[0] + dx, center[1] + dy];
      if (dist > maxSearch + 1e-6 || dist < minHubDist - 1e-6 || !inFrame(pt)) continue;
      if (seaList.length && (containsRegion(seaList, pt) || minDistanceToPolygons(pt, seaList) < riverClear)) {
        continue;
      }
      if (rivers.length && minDistanceToPolyline(pt, rivers) < riverClear) continue;
      if (input.mustKeepSameBank && rivers.length && crossesRiver(center, pt, rivers)) continue;
      stage1Elev[idx] = heightAt(pt);
      stage1Valid[idx] = 1;
    }
  }

  // Score coarse grid using ring neighbor elevations (60..180 m) with zero additional heightAt lookups.
  interface CoarseHit {
    point: Point;
    coarseScore: number;
    r: number;
    c: number;
  }
  const coarseHits: CoarseHit[] = [];
  const rInner = Math.max(1, Math.floor(60 / step));
  const rOuter = Math.max(rInner + 1, Math.ceil(180 / step));
  for (let r = 0; r < cols; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (!stage1Valid[idx]) continue;
      const h = stage1Elev[idx];
      let ringSum = 0;
      let ringCount = 0;
      let localMin = h;
      let localMax = h;
      for (let rr = Math.max(0, r - rOuter); rr <= Math.min(cols - 1, r + rOuter); rr++) {
        for (let cc = Math.max(0, c - rOuter); cc <= Math.min(cols - 1, c + rOuter); cc++) {
          const j = rr * cols + cc;
          if (!stage1Valid[j]) continue;
          const d = Math.hypot((cc - c) * step, (rr - r) * step);
          const hv = stage1Elev[j];
          if (d <= step * 1.5) {
            if (hv < localMin) localMin = hv;
            if (hv > localMax) localMax = hv;
          }
          if (d >= rInner * step && d <= rOuter * step) {
            ringSum += hv;
            ringCount++;
          }
        }
      }
      const meanRing = ringCount > 0 ? ringSum / ringCount : h;
      const prom = h - meanRing;
      const localRelief = localMax - localMin;
      const dx = (c - halfGrid) * step;
      const dy = (r - halfGrid) * step;
      const coarseScore = lowlandPref
        ? -Math.abs(prom - 1.5) * 1.2 - localRelief * 1.5 - Math.hypot(dx, dy) * 0.01
        : prom * 2.4 - Math.max(0, localRelief - maxInternalRange) * 1.6 - Math.hypot(dx, dy) * 0.01;
      coarseHits.push({ point: [center[0] + dx, center[1] + dy], coarseScore, r, c });
    }
  }

  // Fallback to center if coarse grid filtered every cell out (e.g. tight frame / minHubDist).
  if (!coarseHits.length && inFrame(center)) {
    coarseHits.push({ point: [center[0], center[1]], coarseScore: 0, r: halfGrid, c: halfGrid });
  }

  coarseHits.sort((a, b) => b.coarseScore - a.coarseScore);

  // Pick top 48 shortlist while preserving spatial coverage across quadrants.
  const shortlist: CoarseHit[] = [];
  const minSpreadSq = (step * 1.4) ** 2;
  for (const hit of coarseHits) {
    if (shortlist.length < 28) {
      shortlist.push(hit);
    } else if (
      shortlist.length < 48 &&
      shortlist.every(s => (s.point[0] - hit.point[0]) ** 2 + (s.point[1] - hit.point[1]) ** 2 >= minSpreadSq)
    ) {
      shortlist.push(hit);
    }
    if (shortlist.length >= 48) break;
  }

  const hardPass: FortStrongholdCandidate[] = [];
  const softPass: FortStrongholdCandidate[] = [];
  const allEvaluated: FortStrongholdCandidate[] = [];

  const innerR1 = fortRadiusMeters * 0.45;
  const innerR2 = Math.max(8, fortRadiusMeters * 0.85);
  const waterCheckR = fortRadiusMeters + FORT_STRONGHOLD_WATER_CLEARANCE_METERS;
  const defR1 = fortRadiusMeters * 0.5 + 35;
  const defR2 = fortRadiusMeters * 0.5 + 60;
  const defR3 = fortRadiusMeters * 0.5 + 90;
  const appReach = fortRadiusMeters + 75;
  const ringR1 = Math.max(60, fortRadiusMeters + 35);
  const ringR2 = Math.max(120, Math.min(180, fortRadiusMeters + 110));

  for (const { point } of shortlist) {
    const hCenter = heightAt(point);

    // 1. Water clearance hard check.
    if (seaList.length) {
      let waterBad = containsRegion(seaList, point) || minDistanceToPolygons(point, seaList) < waterCheckR;
      if (!waterBad) {
        for (let i = 0; i < 12; i++) {
          const a = (i * Math.PI * 2) / 12;
          const rp: Point = [point[0] + Math.cos(a) * waterCheckR, point[1] + Math.sin(a) * waterCheckR];
          if (containsRegion(seaList, rp)) {
            waterBad = true;
            break;
          }
        }
      }
      if (waterBad) continue;
    }
    if (rivers.length) {
      if (minDistanceToPolyline(point, rivers) < riverClear) continue;
      if (input.mustKeepSameBank && crossesRiver(center, point, rivers)) continue;
    }

    // 2. Summit flatness & shared radial probes across all 16 azimuths.
    let insideSum = hCenter;
    let insideCount = 1;
    let minInside = hCenter;
    let maxInside = hCenter;

    let outerSum = 0;
    let outerCount = 0;
    let defensibleRays = 0;
    let hasValleyInRange = false;
    let hasWaterApproachInRange = false;

    let bestApproachAngle = 0;
    let bestApproachScore = -Infinity;
    let bestAnyAngle = 0;
    let bestAnyGrade = Infinity;
    let hasApproachableRay = false;

    for (let d = 0; d < DIRECTIONS_16; d++) {
      const angle = (d * Math.PI * 2) / DIRECTIONS_16;
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);

      const pIn1: Point = [point[0] + ux * innerR1, point[1] + uy * innerR1];
      const pIn2: Point = [point[0] + ux * innerR2, point[1] + uy * innerR2];
      const h1 = heightAt(pIn1);
      const h2 = heightAt(pIn2);

      // Even-index directions contribute the 8 rays at innerR1 and innerR2 -> 1 + 8 + 8 = 17 inside samples.
      if (d % 2 === 0) {
        insideSum += h1 + h2;
        insideCount += 2;
        if (h1 < minInside) minInside = h1;
        if (h1 > maxInside) maxInside = h1;
        if (h2 < minInside) minInside = h2;
        if (h2 > maxInside) maxInside = h2;
      }

      // Outer ring (60..180 m) elevations for prominence & valley command.
      const pRing1: Point = [point[0] + ux * ringR1, point[1] + uy * ringR1];
      const pRing2: Point = [point[0] + ux * ringR2, point[1] + uy * ringR2];
      const hRing1 = heightAt(pRing1);
      const hRing2 = heightAt(pRing2);
      outerSum += hRing1 + hRing2;
      outerCount += 2;
      if (hCenter - Math.min(hRing1, hRing2) >= 8) hasValleyInRange = true;

      // Defensible arc share at 35 / 60 / 90 m beyond curtain edge.
      const pDef1: Point = [point[0] + ux * defR1, point[1] + uy * defR1];
      const pDef2: Point = [point[0] + ux * defR2, point[1] + uy * defR2];
      const pDef3: Point = [point[0] + ux * defR3, point[1] + uy * defR3];
      const hDef1 = heightAt(pDef1);
      const hDef2 = heightAt(pDef2);
      const hDef3 = heightAt(pDef3);
      const slope1 = (hCenter - hDef1) / Math.max(1, defR1 - fortRadiusMeters * 0.5);
      const slope2 = (hCenter - hDef2) / Math.max(1, defR2 - fortRadiusMeters * 0.5);
      const slope3 = (hCenter - hDef3) / Math.max(1, defR3 - fortRadiusMeters * 0.5);
      const hitSea =
        seaList.length > 0 &&
        (containsRegion(seaList, pDef1) || containsRegion(seaList, pDef2) || containsRegion(seaList, pDef3));
      const dropVal = hCenter - Math.min(hDef1, hDef2, hDef3);
      if (Math.max(slope1, slope2, slope3) >= 0.28 || hitSea || dropVal >= 10) {
        defensibleRays++;
      }

      // Approach feasibility out to fortRadius + 75 m (5 stations).
      const appEnd: Point = [point[0] + ux * appReach, point[1] + uy * appReach];
      let rayBlocked = false;
      let rayMaxStepGrade = 0;
      let prevH = hCenter;
      let prevD = 0;
      const saddleProbeDist = fortRadiusMeters + 25;
      let hSaddle = hCenter;
      for (let k = 1; k <= 5; k++) {
        const distK = (appReach * k) / 5;
        const pk: Point = [point[0] + ux * distK, point[1] + uy * distK];
        if (seaList.length && containsRegion(seaList, pk)) {
          rayBlocked = true;
          break;
        }
        const hk = heightAt(pk);
        if (Math.abs(distK - saddleProbeDist) < appReach * 0.15) hSaddle = hk;
        const stepGrade = Math.abs(hk - prevH) / Math.max(1, distK - prevD);
        if (stepGrade > rayMaxStepGrade) rayMaxStepGrade = stepGrade;
        prevH = hk;
        prevD = distK;
      }
      if (!rayBlocked && rivers.length && crossesRiver(point, appEnd, rivers)) {
        rayBlocked = true;
      }
      const endH = prevH;
      const avgGrade = Math.abs(hCenter - endH) / Math.max(1, appReach);
      if (avgGrade < bestAnyGrade && !rayBlocked) {
        bestAnyGrade = avgGrade;
        bestAnyAngle = angle;
      }
      const viableNeck = !rayBlocked && hCenter - hSaddle <= 8 && hSaddle <= hCenter + 4;
      const walkable = !rayBlocked && (avgGrade <= 0.14 || viableNeck);
      if (walkable) {
        hasApproachableRay = true;
        // Prefer rays descending gently toward valley / hub without excessive step grade.
        const downDrop = hCenter - endH;
        const towardCenter =
          center[0] === point[0] && center[1] === point[1]
            ? 0
            : Math.max(
                0,
                ux * ((center[0] - point[0]) / Math.hypot(center[0] - point[0], center[1] - point[1])) +
                  uy * ((center[1] - point[1]) / Math.hypot(center[0] - point[0], center[1] - point[1]))
              );
        const rayScore =
          (lowlandPref ? -Math.abs(downDrop) : Math.min(20, Math.max(-5, downDrop)) * 0.9) -
          rayMaxStepGrade * 35 +
          towardCenter * 4;
        if (rayScore > bestApproachScore) {
          bestApproachScore = rayScore;
          bestApproachAngle = angle;
        }
      }
    }

    if (rivers.length && minDistanceToPolyline(point, rivers) <= 200) {
      hasWaterApproachInRange = true;
    }

    const internalRangeMeters = maxInside - minInside;
    const meanInside = insideSum / insideCount;
    const meanOuter = outerCount > 0 ? outerSum / outerCount : meanInside;
    const prominenceMeters = meanInside - meanOuter;
    const defensibleArcShare = defensibleRays / DIRECTIONS_16;
    const ridgeBearing = fortRidgeBearing(point, Math.max(25, fortRadiusMeters), heightAt);
    const commandScore = (hasValleyInRange ? 5 : 0) + (hasWaterApproachInRange ? 5 : 0);

    const distFromCenter = Math.hypot(point[0] - center[0], point[1] - center[1]);
    const edgeMargin =
      input.frameHalfMeters !== undefined
        ? Math.max(0, input.frameHalfMeters - Math.max(Math.abs(point[0]), Math.abs(point[1])) - fortRadiusMeters)
        : 120;
    const marginPenalty = distFromCenter * 0.015 + (edgeMargin < 30 ? (30 - edgeMargin) * 0.4 : 0);

    // Weighted §5.2 score.
    let score: number;
    if (lowlandPref) {
      score =
        -Math.abs(prominenceMeters - 1.5) * 1.4 -
        internalRangeMeters * 1.8 +
        (hasWaterApproachInRange ? 6 : 0) +
        (hasApproachableRay ? 4 : -15) -
        marginPenalty;
    } else {
      const promScore = prominenceMeters >= 0 ? Math.min(48, prominenceMeters) * 2.4 : prominenceMeters * 3.5;
      const defScore = 26 * Math.max(0, 1 - Math.abs(defensibleArcShare - 0.78) / 0.78);
      const ridgeFit = ridgeBearing !== undefined ? 6 : 0;
      const flatnessPenalty = Math.max(0, internalRangeMeters - maxInternalRange) * 2.0;
      score =
        promScore +
        defScore +
        ridgeFit +
        commandScore +
        (hasApproachableRay ? 6 : -25) -
        flatnessPenalty -
        marginPenalty;
    }

    const candidate: FortStrongholdCandidate = {
      point,
      elevationMeters: hCenter,
      prominenceMeters,
      internalRangeMeters,
      defensibleArcShare,
      bestApproachAngle: hasApproachableRay ? bestApproachAngle : bestAnyAngle,
      ...(ridgeBearing !== undefined ? { ridgeBearing } : {}),
      commandScore,
      score
    };

    allEvaluated.push(candidate);
    if (hasApproachableRay && internalRangeMeters <= maxInternalRange) {
      hardPass.push(candidate);
    } else if (hasApproachableRay && internalRangeMeters <= maxInternalRange * 1.4) {
      softPass.push(candidate);
    }
  }

  const chosen = hardPass.length ? hardPass : softPass.length ? softPass : allEvaluated;
  chosen.sort((a, b) => b.score - a.score);
  return {
    best: chosen[0],
    candidates: chosen
  };
}

/**
 * Find the natural valley / footslope hub beside `best` along its approach direction and compute the
 * translation vector that brings that hub to `center` (for standalone inland forts, §10 Decision 7).
 */
export function computeStrongholdOriginShift(
  best: FortStrongholdCandidate,
  center: Point,
  fortRadiusMeters: number,
  siteRadiusMeters: number,
  heightAt: (p: Point) => number,
  archetype?: FortTerrainArchetype
): { shift: Point; shiftedBest: Point; valleyHub: Point } {
  const minFoot = Math.max(fortRadiusMeters + 38, Math.min(siteRadiusMeters * 0.58, fortRadiusMeters + 55));
  const maxFoot = Math.max(
    minFoot + 16,
    Math.min(Math.max(siteRadiusMeters * 0.92, fortRadiusMeters + 60), fortRadiusMeters + 108)
  );
  const lowland = archetype === "lowland-moated";

  let bestHub: Point = [
    best.point[0] + Math.cos(best.bestApproachAngle) * ((minFoot + maxFoot) / 2),
    best.point[1] + Math.sin(best.bestApproachAngle) * ((minFoot + maxFoot) / 2)
  ];
  let bestScore = -Infinity;

  const angleOffsetsDeg = [0, -15, 15, -30, 30, -45, 45];
  const distSteps = 4;
  for (const deg of angleOffsetsDeg) {
    const rad = best.bestApproachAngle + (deg * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    for (let s = 0; s <= distSteps; s++) {
      const dist = minFoot + ((maxFoot - minFoot) * s) / distSteps;
      const cand: Point = [best.point[0] + ux * dist, best.point[1] + uy * dist];
      const h = heightAt(cand);
      const drop = best.elevationMeters - h;
      const gradeFromBest = Math.abs(drop) / Math.max(1, dist);
      // Check local ground flatness around candidate hub (+/-12 m).
      const localSlope = Math.max(
        Math.abs(heightAt([cand[0] + 12, cand[1]]) - heightAt([cand[0] - 12, cand[1]])) / 24,
        Math.abs(heightAt([cand[0], cand[1] + 12]) - heightAt([cand[0], cand[1] - 12])) / 24
      );
      const dropScore = lowland
        ? -Math.abs(drop) * 0.8
        : drop >= 14 && drop <= 46
          ? 20 - Math.abs(drop - 30) * 0.3
          : drop > 46
            ? 14 - (drop - 46) * 0.7
            : drop * 1.1;
      const gradePenalty = gradeFromBest > 0.14 ? (gradeFromBest - 0.14) * 140 : gradeFromBest * 15;
      const alignBonus = 4 * (1 - angularDiff(rad, best.bestApproachAngle) / (Math.PI / 4));
      const score = dropScore - gradePenalty - localSlope * 40 + alignBonus;
      if (score > bestScore) {
        bestScore = score;
        bestHub = cand;
      }
    }
  }

  let shiftX = center[0] - bestHub[0];
  let shiftY = center[1] - bestHub[1];
  const shiftMag = Math.hypot(shiftX, shiftY);
  if (shiftMag > 340) {
    const scale = 340 / shiftMag;
    shiftX *= scale;
    shiftY *= scale;
  }
  const shift: Point = [shiftX, shiftY];
  const shiftedBest: Point = [best.point[0] + shift[0], best.point[1] + shift[1]];
  return { shift, shiftedBest, valleyHub: bestHub };
}
