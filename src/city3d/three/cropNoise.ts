import type { Point } from "@/city-editor/types/primitives";

/** Spacing of the ground samples the crop follows. */
const GROUND_STEP = 4;

/** Hash of two lattice coordinates and a salt, 0..1. */
export function cropHash(x: number, y: number, salt: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise over the plan, -1..1, with features about `size` metres across. */
export function noise(x: number, y: number, size: number, salt: number): number {
  const gx = x / size,
    gy = y / size,
    ix = Math.floor(gx),
    iy = Math.floor(gy),
    ease = (t: number) => t * t * (3 - 2 * t),
    fx = ease(gx - ix),
    fy = ease(gy - iy);
  const row = (j: number) => cropHash(ix, j, salt) * (1 - fx) + cropHash(ix + 1, j, salt) * fx;
  return (row(iy) * (1 - fy) + row(iy + 1) * fy) * 2 - 1;
}

export const smooth = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** Sampled once per lattice point and shared by canopy and clumps, so both follow one ground. */
export function latticeGround(heightAt: (p: Point) => number): (x: number, y: number) => number {
  const known = new Map<number, number>();
  const at = (i: number, j: number) => {
    const key = (i + 32768) * 65536 + (j + 32768);
    let h = known.get(key);
    if (h === undefined) {
      h = heightAt([i * GROUND_STEP, j * GROUND_STEP]);
      known.set(key, h);
    }
    return h;
  };
  return (x, y) => {
    const gx = x / GROUND_STEP,
      gy = y / GROUND_STEP,
      i = Math.floor(gx),
      j = Math.floor(gy),
      fx = gx - i,
      fy = gy - j;
    return (
      (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy
    );
  };
}
