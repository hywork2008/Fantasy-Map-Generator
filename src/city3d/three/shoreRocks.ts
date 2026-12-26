import type { RiverShores } from "./shoreMap";

/** Small rocks lying on the natural shores; the same for the same river. */
export interface ShoreRock {
  x: number;
  y: number;
  /** Metres from the water's edge, negative in the water. */
  inland: number;
  size: number;
  turn: number;
  flat: number;
  shade: number;
  piece: 0 | 1 | 2;
}

const MOST_ROCKS = 1500;
/** Rocks on a square metre of the finest and the coarsest shore. */
const DENSITY = { fine: 0.05, coarse: 0.2 } as const;

function hash(x: number, y: number, k: number): number {
  let h = Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(y * 100), 19349663) ^ Math.imul(k, 83492791);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

export function shoreRocks(shores: RiverShores): ShoreRock[] {
  const rocks: ShoreRock[] = [];
  for (const run of shores.runs)
    for (let i = 0; i + 1 < run.length; i++) {
      const a = run[i],
        b = run[i + 1];
      if (a.armour > 0.05) continue;
      const length = Math.hypot(b.point[0] - a.point[0], b.point[1] - a.point[1]),
        inWater = Math.min(0.9, a.run * 0.5),
        depth = a.width * 0.85 + inWater,
        roll = (k: number) => hash(a.point[0], a.point[1], k),
        expected = length * depth * (DENSITY.fine + (DENSITY.coarse - DENSITY.fine) * a.grain ** 2),
        count = Math.floor(expected) + (roll(0) < expected % 1 ? 1 : 0);
      for (let n = 0; n < count; n++) {
        const k = 1 + n * 8,
          t = roll(k),
          inland = roll(k + 1) * depth - inWater,
          at = (c: 0 | 1) => a.point[c] + (b.point[c] - a.point[c]) * t + a.out[c] * inland;
        rocks.push({
          x: at(0),
          y: at(1),
          inland,
          size: 0.22 + (0.35 + a.grain * 0.95) * roll(k + 2) ** 2,
          turn: roll(k + 3) * Math.PI * 2,
          flat: 0.55 + roll(k + 4) * 0.4,
          shade: 0.62 + roll(k + 5) * 0.38,
          piece: Math.floor(roll(k + 6) * 3) as 0 | 1 | 2
        });
      }
    }
  if (rocks.length <= MOST_ROCKS) return rocks;
  // Thinned evenly along the river.
  const keep = MOST_ROCKS / rocks.length;
  return rocks.filter((_, i) => Math.floor((i + 1) * keep) > Math.floor(i * keep));
}
