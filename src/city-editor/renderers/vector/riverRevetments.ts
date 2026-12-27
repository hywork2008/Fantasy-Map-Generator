import type { Point } from "@/city-editor/types/primitives";
import type { BankStyle } from "@/city3d/three/shoreMap";
import type { StreetHit } from "./reliefStreets";
import { type ReliefPrism, STONE_COLOR } from "./reliefYards";

/**
 * Revetments along a river through a town on natural relief (docs/plan/ce-meshless-natural-relief.md §5.2.5, P8i-3).
 * Where a street runs along the river a few metres from its water and stands well over it, the strip of bank between
 * is walled at the water's edge and filled up to the street, a stone embankment instead of a steep bank of earth.
 */
/** A street this near the water (its edge, from the water's edge) is held by a revetment. */
const REVETMENT_REACH_METERS = 4;
/** Below this over the water, the bank between the street and the water is left as it is. */
const REVETMENT_MIN_RISE_METERS = 0.8;
/** A bank no steeper than this (rise over run) is left as it is. */
const REVETMENT_MIN_FALL = 0.5;
/** The revetment's foot, below the water. */
const REVETMENT_FOOT_METERS = 1.5;
const STATION_METERS = 2;
const STEP_METERS = 0.25;
const WALK_COLOR = "#c9bfa9";
/** The wall by what the town holds its banks with. */
const WALL_COLOR: Readonly<Record<BankStyle, string>> = {
  wattle: "#77624a",
  pitching: STONE_COLOR,
  masonry: "#b0a898",
  concrete: "#b4b4ae"
};

export interface RevetmentRiver {
  centerline: Point[];
  /** Half the water's width at each centre-line point. */
  halfWidths: number[];
}

export function planRiverRevetments(
  rivers: readonly RevetmentRiver[],
  waterAt: (p: Point) => number | null,
  groundAt: (p: Point) => number,
  streetAt: (p: Point) => StreetHit | null,
  /** Where something else holds the bank (a quay, a bridge's head). */
  skip: (p: Point) => boolean,
  style: BankStyle = "pitching"
): ReliefPrism[] {
  const prisms: ReliefPrism[] = [];
  rivers.forEach((river, r) => {
    const stations = resample(river);
    for (const side of [1, -1] as const) {
      type Hold = { edge: Point; street: Point; top: number; foot: number };
      const holds: (Hold | null)[] = stations.map(({ point: c, normal, half }) => {
        const level = waterAt(c);
        if (level === null) return null;
        const at = (d: number): Point => [c[0] + normal[0] * d * side, c[1] + normal[1] * d * side];
        // The water's edge, from about the half width.
        let edge = Math.max(0, half - 1);
        while (edge < half + 2 && waterAt(at(edge + STEP_METERS)) !== null) edge += STEP_METERS;
        if (waterAt(at(edge + STEP_METERS)) !== null) return null;
        for (let gap = STEP_METERS; gap <= REVETMENT_REACH_METERS; gap += STEP_METERS) {
          const p = at(edge + gap),
            hit = streetAt(p);
          if (!hit) continue;
          if (hit.kind === "square") return null;
          const rise = hit.z - level;
          if (rise < REVETMENT_MIN_RISE_METERS || rise / gap < REVETMENT_MIN_FALL) return null;
          // A street cut into the bank is held by its own cut face: only a street standing over the bank is filled.
          for (let d = 0; d < gap; d += STEP_METERS) {
            const q = at(edge + d);
            if (skip(q) || groundAt(q) > hit.z + 0.1) return null;
          }
          return { edge: at(edge), street: p, top: hit.z, foot: level - REVETMENT_FOOT_METERS };
        }
        return null;
      });
      for (let i = 0; i + 1 < holds.length; i++) {
        const a = holds[i],
          b = holds[i + 1];
        if (!a || !b) continue;
        const ring: Point[] = side > 0 ? [a.edge, b.edge, b.street, a.street] : [b.edge, a.edge, a.street, b.street],
          ends = side > 0 ? [a, b, b, a] : [b, a, a, b];
        prisms.push({
          id: `revetment:${r}:${side}:${i}`,
          ring,
          bottom: ends.map(h => h.foot),
          top: ends.map(h => h.top),
          sideColor: WALL_COLOR[style],
          capColor: WALK_COLOR
        });
      }
    }
  });
  return prisms;
}

/** The centre line every STATION_METERS, with its left normal and half width. */
function resample(river: RevetmentRiver) {
  const out: { point: Point; normal: Point; half: number }[] = [];
  const line = river.centerline;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i],
      b = line[i + 1],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-6) continue;
    const normal: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length],
      n = Math.max(1, Math.round(length / STATION_METERS));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({
        point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        normal,
        half: river.halfWidths[i] + (river.halfWidths[i + 1] - river.halfWidths[i]) * t
      });
    }
  }
  return out;
}
