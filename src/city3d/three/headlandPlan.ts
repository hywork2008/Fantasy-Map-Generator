import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type CropPlan, cropTileKey } from "./cropFieldPlan";
import { cropHash, latticeGround } from "./cropNoise";
import { type CropHabit, HEADLAND_HABIT } from "./cropPeriod";
import { CROP_TILE_METERS, WEED_FLOATS, WEED_ROOM } from "./cropPlanSettings";
import { WEED_METERS, WEED_PATCH_METERS, WEED_PLANTS, weedChances, weedKinds } from "./cropWeedKinds";

/** Edges are kept by bands of this many metres of y, so that a point is tested against the few beside it. */
const BAND_METERS = 4;
type Edge = readonly [ax: number, ay: number, bx: number, by: number];

/** Whether a point lies in one of many polygons that do not overlap (their shared edges count twice, so not at all). */
export function insideAny(polygons: readonly VectorPolygon[]): (x: number, y: number) => boolean {
  const bands = new Map<number, Edge[]>();
  for (const { outer, holes } of polygons)
    for (const ring of [outer, ...holes])
      ring.forEach(([ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length];
        if (ay === by) return;
        const last = Math.floor(Math.max(ay, by) / BAND_METERS);
        for (let band = Math.floor(Math.min(ay, by) / BAND_METERS); band <= last; band++) {
          const edges = bands.get(band);
          if (edges) edges.push([ax, ay, bx, by]);
          else bands.set(band, [[ax, ay, bx, by]]);
        }
      });
  return (x, y) => {
    let inside = false;
    for (const [ax, ay, bx, by] of bands.get(Math.floor(y / BAND_METERS)) ?? [])
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    return inside;
  };
}

/**
 * The rough grass on the arable that no strip covers: headlands, field tracks and corners. Its ground is the arable's own
 * flat surface, so this plan has plants alone.
 */
export function planHeadland(
  arable: readonly VectorPolygon[],
  strips: readonly VectorPolygon[],
  heightAt: ((p: Point) => number) | undefined,
  datum = 0,
  habit: CropHabit = HEADLAND_HABIT
): CropPlan {
  const onArable = insideAny(arable),
    onStrip = insideAny(strips),
    groundAt = heightAt ? latticeGround(heightAt) : () => datum,
    kinds = weedKinds(habit),
    tiles = new Set<number>();
  for (const { outer } of arable) {
    const xs = outer.map(p => Math.floor(p[0] / CROP_TILE_METERS)),
      ys = outer.map(p => Math.floor(p[1] / CROP_TILE_METERS));
    const [x1, y1] = [Math.max(...xs), Math.max(...ys)];
    for (let ix = Math.min(...xs); ix <= x1; ix++)
      for (let iy = Math.min(...ys); iy <= y1; iy++) tiles.add(cropTileKey(ix, iy));
  }
  const tileGround = (ix: number, iy: number, meters: number) =>
    groundAt((ix + 0.5) * meters, (iy + 0.5) * meters) - datum;
  return {
    surfaces: [],
    standingAt: () => undefined,
    tileGround,
    hasTile: (ix, iy, meters) => meters === CROP_TILE_METERS && tiles.has(cropTileKey(ix, iy)),
    fillTile: (ix, iy, meters) => ({ count: 0, low: 0, high: 0, ground: tileGround(ix, iy, meters) }),
    fillWeeds(ix, iy, out) {
      const cells = CROP_TILE_METERS / WEED_METERS,
        blocks = CROP_TILE_METERS / WEED_PATCH_METERS,
        each = cells / blocks,
        ground = tileGround(ix, iy, CROP_TILE_METERS),
        cx = (ix + 0.5) * CROP_TILE_METERS,
        cy = (iy + 0.5) * CROP_TILE_METERS,
        room = Math.min(WEED_ROOM, Math.floor(out.length / WEED_FLOATS));
      let count = 0;
      const plant = (gx: number, gy: number, chances: readonly number[]) => {
        let rest = cropHash(gx, gy, 50);
        const k = chances.findIndex(chance => {
          rest -= chance;
          return rest < 0;
        });
        if (k < 0) return;
        const x = (gx + cropHash(gx, gy, 51)) * WEED_METERS,
          y = (gy + cropHash(gx, gy, 52)) * WEED_METERS;
        if (!onArable(x, y) || onStrip(x, y)) return;
        const { plants, low, high } = WEED_PLANTS[kinds[k]];
        let i = 0;
        for (let left = cropHash(gx, gy, 53) - plants[0][1]; left >= 0 && i < plants.length - 1; left -= plants[i][1])
          i++;
        const o = count++ * WEED_FLOATS;
        out[o] = x - cx;
        out[o + 1] = groundAt(x, y) - datum - ground;
        out[o + 2] = cy - y;
        out[o + 3] = cropHash(gx, gy, 54) * Math.PI * 2;
        out[o + 4] = low + (high - low) * cropHash(gx, gy, 55);
        out[o + 5] = (cropHash(gx, gy, 56) - 0.5) * 0.16;
        out[o + 6] = (cropHash(gx, gy, 57) - 0.5) * 0.16;
        out[o + 7] = plants[i][0] + 0.999 * cropHash(gx, gy, 58);
      };
      for (let bx = 0; bx < blocks; bx++)
        for (let by = 0; by < blocks; by++) {
          const chances = weedChances(
            habit,
            kinds,
            cx + (bx + 0.5 - blocks / 2) * WEED_PATCH_METERS,
            cy + (by + 0.5 - blocks / 2) * WEED_PATCH_METERS
          );
          for (let i = 0; i < each; i++)
            for (let j = 0; j < each && count < room; j++)
              plant(ix * cells + bx * each + i, iy * cells + by * each + j, chances);
        }
      return count;
    }
  };
}
