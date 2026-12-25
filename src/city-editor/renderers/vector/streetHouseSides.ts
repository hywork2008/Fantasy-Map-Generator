/**
 * Which side walls of a placed street house its neighbours leave in view (docs/plan/ce-workhome-exposed-sides.md
 * §3): judged when the 3D view is drawn, from the houses and buildings standing beside it, so an edit that clears a
 * neighbour shows the wall it hid. Never saved.
 */

import type { StreetHouseSides } from "@/buildings/medieval/opusWorkhomeProfiles";
import {
  type StreetHouseExterior,
  streetHouseEnvelope,
  streetHouseStoreyTops
} from "@/buildings/medieval/streetHouses";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorRenderSurface } from "./renderDataTypes";

/** A building beside a street house: its plan ring and the height of its eaves above the datum. */
export interface SideNeighbour {
  ring: Point[];
  top: number;
  box?: readonly [number, number, number, number];
}

export interface SideJudgedHouse {
  position: Point;
  facingDegrees: number;
  /** The envelope: width along the model's X (the street front), depth along Z. */
  width: number;
  depth: number;
  /** Base of the model above the datum. */
  base: number;
  /** Wall tops of the storeys over the base, ground storey first (`streetHouseStoreyTops`). */
  storeyTops: readonly number[];
}

/** Distances out from the side the neighbour is looked for at: a shared plot line, or the gap a plot grid leaves. */
const PROBES = [0.15, 0.45];
/** Points along the side's depth, kept off its corners. */
const SAMPLES = 10;
const END_INSET = 0.3;
/** A storey is hidden where its neighbour stands along this share of the side... */
const COVERED_SHARE = 0.8;
/** ...with its eaves no lower than this under the storey's wall top. */
const HEIGHT_SLACK = 0.5;

export function boxOfRing(ring: readonly Point[]): readonly [number, number, number, number] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of ring) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** The first storey seen on each side, or undefined when both are party walls. */
export function streetHouseSides(
  house: SideJudgedHouse,
  neighbours: readonly SideNeighbour[]
): StreetHouseSides | undefined {
  const a = (house.facingDegrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  // Model X and Z to the plan: the inverse of the view's local frame (x = dx·c + dy·s, z = dx·s − dy·c).
  const toPlan = (x: number, z: number): Point => [
    house.position[0] + x * c + z * s,
    house.position[1] + x * s - z * c
  ];
  const reach = house.width / 2 + Math.max(...PROBES) + 0.01,
    r = Math.hypot(reach, house.depth / 2),
    nearby = neighbours.filter(n => {
      const [x0, y0, x1, y1] = n.box ?? boxOfRing(n.ring);
      return (
        x1 >= house.position[0] - r &&
        x0 <= house.position[0] + r &&
        y1 >= house.position[1] - r &&
        y0 <= house.position[1] + r
      );
    });
  const sideOf = (out: 1 | -1): number | undefined => {
    // The tallest neighbour eave at each point along the side.
    const tops = Array.from({ length: SAMPLES }, (_, i) => {
      const z = -house.depth / 2 + END_INSET + ((i + 0.5) * (house.depth - 2 * END_INSET)) / SAMPLES;
      let top = -Infinity;
      for (const d of PROBES) {
        const p = toPlan(out * (house.width / 2 + d), z);
        for (const n of nearby) if (n.top > top && pointInPolygon(p, n.ring)) top = n.top;
      }
      return top;
    });
    const seen = house.storeyTops.findIndex(
      wall => tops.filter(t => t >= house.base + wall - HEIGHT_SLACK).length < COVERED_SHARE * SAMPLES
    );
    return seen < 0 ? undefined : seen;
  };
  const left = sideOf(-1),
    right = sideOf(1);
  return left === undefined && right === undefined
    ? undefined
    : { ...(left !== undefined ? { left } : {}), ...(right !== undefined ? { right } : {}) };
}

/** The houses and placed buildings of a view, as neighbours a street house's sides may stand against (§3.2). */
export function streetHouseSideNeighbours(
  surfaces: readonly VectorRenderSurface[]
): (SideNeighbour & { id: string })[] {
  const result: (SideNeighbour & { id: string })[] = [];
  for (const surface of surfaces) {
    if (surface.kind !== "building") continue;
    const houses = surface.houses;
    if (houses) {
      if (houses.village) continue;
      surface.polygons.forEach((polygon, i) => {
        result.push({
          id: houses.ids[i],
          ring: polygon.outer,
          box: boxOfRing(polygon.outer),
          top: houses.elevationsMeters[i] + (houses.massing?.[i]?.eaveHeightMeters ?? houses.heightsMeters[i])
        });
      });
      continue;
    }
    const p = surface.placement;
    if (!p) continue;
    // A street house's eaves; any other building's saved height.
    const tops = p.exterior && streetHouseStoreyTops(p.modelId, p.exterior),
      height = tops?.at(-1) ?? p.building?.heightMeters ?? p.display?.heightMeters;
    if (height === undefined) continue;
    for (const polygon of surface.polygons)
      result.push({
        id: p.id,
        ring: polygon.outer,
        box: boxOfRing(polygon.outer),
        top: surface.elevationMeters + height
      });
  }
  return result;
}

/** The sides a placed shop-house or guild house shows among its neighbours; undefined for two party walls. */
export function placedStreetHouseSides(
  p: VectorPlacement,
  front: StreetHouseExterior,
  base: number,
  neighbours: readonly (SideNeighbour & { id: string })[]
): StreetHouseSides | undefined {
  const storeyTops = streetHouseStoreyTops(p.modelId, front);
  if (!storeyTops) return undefined;
  const [width, depth] = streetHouseEnvelope(p.modelId, front);
  return streetHouseSides(
    { position: p.position, facingDegrees: p.facingDegrees, width, depth, base, storeyTops },
    neighbours.filter(n => n.id !== p.id)
  );
}
