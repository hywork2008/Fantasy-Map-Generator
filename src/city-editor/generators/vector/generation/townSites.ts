import { placementFootprint } from "@/buildings/placementModels";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { clipHalfPlane, insetConvexKernel } from "@/city-editor/generators/lotGeometry";
import { regionArea, regionsExceed } from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorBlock, VectorCivicOptions, VectorPolygon } from "@/city-editor/types/vector/generation";
import { CIVIC_PALACE_MODEL_ID, type PlacedCivicCentre, vectorCivicLayout } from "./civic";
import type { TownPatch } from "./townPatches";

/** Patches nearest the centre the square may take. */
const PLAZA_CHOICES = 6;
/** Spacing of the places tried for a building in a block. */
const FIT_STEP_METERS = 2;
/** A churchyard this share of its size asked still serves beside its church. */
const LEAST_YARD_SHARE = 0.4;
const FORECOURT_METERS = 6;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Whether a block is near enough convex for a square, a church or a churchyard: they are laid out on the kernel seen
 * from its whole outline. */
const LEAST_KERNEL_SHARE = 0.6;
const YARD_EDGE_METERS = 1.4;
const openGround = (p: VectorPolygon) => {
  if (p.holes.length || p.outer.length < 3 || !simpleContour(p.outer, true)) return false;
  const kernel = insetConvexKernel(
    p.outer,
    p.outer.map(() => YARD_EDGE_METERS)
  );
  return kernel.length >= 3 && regionArea({ outer: kernel, holes: [] }) >= regionArea(p) * LEAST_KERNEL_SHARE;
};

interface Turned {
  center: Point;
  angle: number;
  outline: VectorPolygon;
}

/** Every place a `width` × `depth` box fits in the block, turned along each of its sides. */
function* boxesIn(block: VectorPolygon, width: number, depth: number): Generator<Turned> {
  const angles: number[] = [];
  block.outer.forEach((a, i) => {
    const b = block.outer[(i + 1) % block.outer.length];
    if (distance(a, b) < 10) return;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (const turn of [0, Math.PI / 2]) {
      const at = angle + turn;
      if (!angles.some(k => Math.abs(Math.sin(k - at)) < 0.05 && Math.cos(k - at) > 0)) angles.push(at);
    }
  });
  for (const angle of angles) {
    const u: Point = [Math.cos(angle), Math.sin(angle)],
      v: Point = [-u[1], u[0]],
      s = block.outer.map(p => p[0] * u[0] + p[1] * u[1]),
      t = block.outer.map(p => p[0] * v[0] + p[1] * v[1]);
    for (let x = Math.min(...s) + width / 2; x <= Math.max(...s) - width / 2; x += FIT_STEP_METERS)
      for (let y = Math.min(...t) + depth / 2; y <= Math.max(...t) - depth / 2; y += FIT_STEP_METERS) {
        const at = (a: number, b: number): Point => [u[0] * a + v[0] * b, u[1] * a + v[1] * b],
          outer = [
            at(x - width / 2, y - depth / 2),
            at(x + width / 2, y - depth / 2),
            at(x + width / 2, y + depth / 2),
            at(x - width / 2, y + depth / 2)
          ];
        if (!outer.every(p => pointInPolygon(p, block.outer))) continue;
        const outline = { outer, holes: [] };
        if (!regionsExceed([outline], [block], 0.05)) yield { center: at(x, y), angle, outline };
      }
  }
}

/** The land blocks a town's patches became, one per patch: the largest standing in each. */
function groundOf(patches: readonly TownPatch[], blocks: readonly VectorBlock[]): (VectorPolygon | undefined)[] {
  return patches.map(patch => {
    const [best] = blocks
      .filter(b => pointInPolygon(polygonCentroid(b.outer), patch.ring))
      .sort((a, b) => b.areaMeters2 - a.areaMeters2);
    return best && { outer: best.outer, holes: best.holes };
  });
}

/**
 * The civic centre of an unwalled town (docs/plan/ce-meshless-unwalled-irregular-town.md §5.4): the square is a whole
 * block on a main road, so the road runs past it; the church stands in a block beside it, off the road where it can,
 * with its churchyard in the rest of the block or in another. Undefined where no block takes the square.
 */
export function placeTownCivicCentre(
  population: number,
  options: VectorCivicOptions,
  patches: readonly TownPatch[],
  blocks: readonly VectorBlock[],
  hub: Point
): PlacedCivicCentre {
  const layout = vectorCivicLayout(population, options),
    ground = groundOf(patches, blocks).map(g => (g && openGround(g) ? g : undefined)),
    used = new Set<number>(),
    specs: PlacedCivicCentre["specs"] = [],
    placed: PlacedCivicCentre = { specs };
  const plazaSpec = layout.specs.find(s => s.id === "feature:civic-plaza"),
    churchSpec = layout.specs.find(s => s.id === "feature:civic-church"),
    yardSpec = layout.specs.find(s => s.id === "feature:civic-cemetery");
  let focus: Point = hub,
    beside = patches.map((_, i) => i);
  if (plazaSpec) {
    const wanted = regionArea(plazaSpec.boundary),
      misfit = (i: number) => Math.abs(Math.log(regionArea(ground[i]!) / wanted)),
      near = patches
        .map((p, i) => ({ i, d: distance(p.centre, hub) }))
        .filter(({ i }) => ground[i])
        .sort((a, b) => a.d - b.d)
        .slice(0, PLAZA_CHOICES)
        .map(n => n.i),
      choices = near.filter(i => patches[i].onRoad),
      [plaza] = (choices.length ? choices : near).sort((a, b) => misfit(a) - misfit(b));
    if (plaza !== undefined) {
      const boundary = ground[plaza]!;
      used.add(plaza);
      focus = polygonCentroid(boundary.outer);
      specs.push({ id: plazaSpec.id, kind: plazaSpec.kind, boundary, center: focus });
      const next = new Set(patches[plaza].neighbours);
      beside.sort((a, b) => Number(next.has(b)) - Number(next.has(a)) || a - b);
    }
  }
  // Off the main roads first among the square's neighbours, then the other blocks in the order the town took them.
  const free = () => beside.filter(i => ground[i] && !used.has(i));
  const nextTo = (i: number) =>
    specs.length ? patches[i].neighbours.some(j => used.has(j)) : distance(patches[i].centre, hub) < 120;
  if (churchSpec) {
    const { church } = layout,
      width = church.length + 4,
      depth = church.width + 4,
      yard = yardSpec ? regionArea(yardSpec.boundary) : 0;
    let best:
      | {
          i: number;
          at: Turned;
          close: VectorPolygon;
          yard?: { boundary: VectorPolygon; axes: [Point, Point] };
          score: number;
        }
      | undefined;
    beside = [...free()].sort(
      (a, b) => Number(nextTo(b)) - Number(nextTo(a)) || Number(patches[a].onRoad) - Number(patches[b].onRoad) || a - b
    );
    for (const [rank, i] of beside.entries()) {
      if (rank >= 10 && best) break;
      const block = ground[i]!;
      for (const at of boxesIn(block, width, depth)) {
        // The yard is what the block holds beyond the church's long side.
        let taken: { boundary: VectorPolygon; axes: [Point, Point] } | undefined,
          close = block;
        if (yard)
          for (const side of [1, -1]) {
            const n: Point = [-Math.sin(at.angle) * side, Math.cos(at.angle) * side],
              line = at.center[0] * n[0] + at.center[1] * n[1] + depth / 2,
              boundary = { outer: clipHalfPlane(block.outer, [-n[0], -n[1]], -line), holes: [] };
            if (!openGround(boundary) || regionArea(boundary) < yard * LEAST_YARD_SHARE) continue;
            if (taken && regionArea(taken.boundary) >= regionArea(boundary)) continue;
            taken = { boundary, axes: [[n[1], -n[0]], n] };
            close = { outer: clipHalfPlane(block.outer, n, line), holes: [] };
          }
        const score =
          rank * 30 +
          distance(at.center, focus) * 0.5 -
          (taken ? 60 * Math.min(1, regionArea(taken.boundary) / yard) : 0);
        if (!best || score < best.score) best = { i, at, close, yard: taken, score };
      }
    }
    if (best) {
      used.add(best.i);
      placed.church = { center: best.at.center, angle: best.at.angle };
      specs.push({ id: churchSpec.id, kind: churchSpec.kind, boundary: best.close, center: best.at.center });
      if (best.yard)
        specs.push({
          id: "feature:civic-cemetery",
          kind: "cemetery",
          boundary: best.yard.boundary,
          center: polygonCentroid(best.yard.boundary.outer),
          axes: best.yard.axes
        });
    }
  }
  /** The first free block holding a box, its side of length `width` toward the town's focus. */
  const boxNear = (width: number, depth: number) => {
    for (const i of free()) {
      let best: Turned | undefined;
      for (const at of boxesIn(ground[i]!, width, depth)) {
        const toward = (focus[0] - at.center[0]) * Math.sin(at.angle) - (focus[1] - at.center[1]) * Math.cos(at.angle);
        if (toward >= 0 && (!best || distance(at.center, focus) < distance(best.center, focus))) best = at;
      }
      if (best) return { i, at: best };
    }
    return undefined;
  };
  if (yardSpec && !specs.some(s => s.kind === "cemetery"))
    for (const scale of [1, 0.8, 0.6]) {
      const found = boxNear(layout.cemetery.lengthMeters * scale, layout.cemetery.depthMeters * scale);
      if (!found) continue;
      const { angle, outline, center } = found.at;
      used.add(found.i);
      specs.push({
        id: "feature:civic-cemetery",
        kind: "cemetery",
        boundary: outline,
        center,
        axes: [
          [Math.cos(angle), Math.sin(angle)],
          [-Math.sin(angle), Math.cos(angle)]
        ]
      });
      break;
    }
  const hall = options.palace && placementFootprint(CIVIC_PALACE_MODEL_ID, "low");
  if (hall) {
    const found = boxNear(hall.halfX * 2 + 2 * FORECOURT_METERS, hall.halfZ * 2 + 2 * FORECOURT_METERS);
    if (found) {
      used.add(found.i);
      placed.palace = { center: found.at.center, angle: found.at.angle };
      specs.push({
        id: "feature:civic-palace",
        kind: "palace",
        boundary: found.at.outline,
        center: found.at.center
      });
    }
  }
  return placed;
}
