import { joinVectorGenerationAnchors } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/generation/urbanPacking";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { UrbanTown } from "./town";

interface LaneCandidate {
  block: VectorBlock;
  pathId: string;
  depth: number;
  anchor: ReturnType<typeof nearestRoadAnchor>;
  start: Point;
  end: Point;
}

/** How far a lane runs into the block from `p` along `normal`, by doubling and then halving; under 20 m, none. */
function laneDepth(block: VectorBlock, p: Point, normal: Point): number | undefined {
  const insideAt = (d: number) => containsRegion([block], [p[0] + normal[0] * d, p[1] + normal[1] * d]);
  if (!insideAt(20)) return undefined;
  let lo = 20,
    hi = 40;
  while (hi <= 2000 && insideAt(hi)) {
    lo = hi;
    hi *= 2;
  }
  hi = Math.min(hi, 2000);
  if (insideAt(hi)) lo = hi;
  else
    while (hi - lo > 2) {
      const mid = (lo + hi) / 2;
      if (insideAt(mid)) lo = mid;
      else hi = mid;
    }
  return lo < 20 ? undefined : lo;
}

/**
 * Frontage-rooted cul-de-sacs follow free land; no cells, vertex snapping or global grid.
 * Length follows the block, not two lot-depths, so a small lane budget still fronts the interior. The deepest first.
 * The CE perimeter plan lays out its own streets; straight lanes are only for the other modes.
 */
export function straightLaneCandidates(town: UrbanTown, blocks: readonly VectorBlock[]): LaneCandidate[] {
  const { doc, settings } = town,
    candidates: LaneCandidate[] = [];
  if (town.continuation || town.organicMode) return candidates;
  for (const block of blocks) {
    if (!block.reachable) continue;
    for (const f of block.frontage) {
      const tangent: Point = [(f.to[0] - f.from[0]) / f.lengthMeters, (f.to[1] - f.from[1]) / f.lengthMeters];
      for (
        let offset = settings.laneSpacingMeters / 2;
        offset + 2 < f.lengthMeters;
        offset += settings.laneSpacingMeters
      ) {
        const p: Point = [f.from[0] + tangent[0] * offset, f.from[1] + tangent[1] * offset];
        let normal: Point = [-tangent[1], tangent[0]];
        if (!containsRegion([block], [p[0] + normal[0] * 0.1, p[1] + normal[1] * 0.1]))
          normal = [-normal[0], -normal[1]];
        const depth = laneDepth(block, p, normal);
        if (depth === undefined) continue;
        const anchor = nearestRoadAnchor(doc.paths[f.pathId], p);
        candidates.push({
          block,
          pathId: f.pathId,
          depth,
          anchor,
          start: evaluateAnchor(doc.paths[f.pathId], anchor),
          end: [p[0] + normal[0] * (depth - 3), p[1] + normal[1] * (depth - 3)]
        });
      }
    }
  }
  return candidates.sort((a, b) => b.depth - a.depth || a.pathId.localeCompare(b.pathId));
}

/** Adds a lane to the town, unless it leaves its block or crosses another road. */
function adoptLane({ doc, settings, ownedPaths }: UrbanTown, candidate: LaneCandidate): boolean {
  const { start, end, anchor, pathId: parentId, block } = candidate;
  if (!(Math.hypot(end[0] - start[0], end[1] - start[1]) > 0.05)) return false;
  let id = `urban-lane:${ownedPaths.length}`;
  while (doc.paths[id]) id += "x";
  try {
    const lane = {
      id,
      revision: 0,
      role: "road" as const,
      origin: "automatic" as const,
      editPolicy: "editable" as const,
      source: curveSource([start, end], "polyline", false),
      width: { leftMeters: settings.laneWidthMeters / 2, rightMeters: settings.laneWidthMeters / 2, stations: [] }
    };
    const surface = pathSurface(lane),
      allowed = regionBoolean([block], [pathSurface(doc.paths[parentId])], "union");
    // The mouth can cover a few square meters of the next block. A lane that misses its own block is larger.
    const outside = regionBoolean([surface], allowed, "difference").reduce((n, p) => n + regionArea(p), 0);
    if (outside > 20) return false;
    if (
      Object.values(doc.paths)
        .filter(p => p.role === "road" && p.id !== parentId)
        .some(p => regionsOverlap([surface], [pathSurface(p)], 1e-5))
    )
      return false;
    doc.paths[id] = lane;
  } catch {
    return false;
  }
  joinVectorGenerationAnchors(doc, [anchor, { pathId: id, segmentId: "segment:0", t: 0 }]);
  ownedPaths.push(id);
  return true;
}

/** Lays the candidates that keep their distance from one another, up to the lane budget. */
export function layStraightLanes(town: UrbanTown, candidates: readonly LaneCandidate[]): void {
  const { settings, ownedPaths } = town,
    mouths: Point[] = [];
  let trials = 0;
  for (const candidate of candidates) {
    const { start } = candidate;
    if (ownedPaths.length >= settings.maxLanes || trials >= settings.maxLanes * 8) break;
    if (mouths.some(q => Math.hypot(q[0] - start[0], q[1] - start[1]) < settings.laneSpacingMeters * 0.5)) continue;
    trials++;
    if (adoptLane(town, candidate)) mouths.push(start);
  }
}
