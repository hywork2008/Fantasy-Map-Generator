/** The open ground kept before the walls: its outline, and what lies on it (docs/plan/ce-meshless-wall-clearance-ground.md). */

import { standardGlacisMeters } from "@/city-editor/generators/defenseClearance";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { growthRandom } from "@/utils/urbanMorphology";
import { vectorApproachBands } from "./suburbs";

const DISC_SIDES = 24;
/** Discs this far apart keep the union's edge within a few decimetres of an even line. */
const DISC_STEP_METERS = { clearance: 4, foot: 2.5 } as const;
/** Discs joined at a time: those of a long wall would overrun the polygon kernel's budget at once. */
const UNION_BATCH = 200;
/** The clearance is a least width: the band is up to this share wider, drifting slowly along the wall. */
const DRIFT_SHARE = 0.2;
/** Lengths of the drift's waves along the wall, metres, and their weights. */
const DRIFT_WAVES = [
  [170, 0.5],
  [70, 0.33],
  [31, 0.17]
] as const;
/** Makes up for the chords of the discs and the hollows between them. */
const DISC_MARGIN = 1.02;

/** The trodden strip at the foot of a wall, beyond its thickness, and the trodden ground before a gate. */
const FOOT_METERS = { least: 1, most: 3 } as const;
const GATE_METERS = 11;

const disc = ([x, y]: Point, r: number): VectorPolygon => ({
  outer: Array.from({ length: DISC_SIDES }, (_, i): Point => {
    const a = (i / DISC_SIDES) * Math.PI * 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  }),
  holes: []
});

/** Ground along a wall with a round, uneven edge. `widthAt` is given a drift of 0..1 at each point. */
function groundAlong(
  path: VectorPath,
  seed: string,
  step: number,
  widthAt: (p: Point, drift: number) => number
): VectorPolygon[] {
  const line = samplePath(path).map(s => s.point),
    closed = pathIsClosed(path);
  if (closed) line.push(line[0]);
  const lengths = line.slice(1).map((b, i) => Math.hypot(b[0] - line[i][0], b[1] - line[i][1])),
    total = lengths.reduce((n, l) => n + l, 0);
  if (total < 1e-6) return [];
  // Whole waves, so that the edge of a closed wall meets itself.
  const waves = DRIFT_WAVES.map(([meters, weight], i) => ({
      turns: Math.max(1, Math.round(total / meters)) * Math.PI * 2,
      phase: growthRandom(`${seed}:${path.id}:${i}`) * Math.PI * 2,
      weight
    })),
    out: VectorPolygon[] = [];
  const put = (p: Point, at: number) => {
    const drift = waves.reduce((n, w) => n + w.weight * (0.5 + 0.5 * Math.sin((at / total) * w.turns + w.phase)), 0);
    out.push(disc(p, widthAt(p, drift) * DISC_MARGIN));
  };
  // Evenly by length: a curved wall is sampled every few decimetres.
  let before = 0,
    next = 0;
  lengths.forEach((l, i) => {
    const [a, b] = [line[i], line[i + 1]];
    for (; next < before + l; next += step) {
      const t = (next - before) / l;
      put([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], next);
    }
    // A corner has a disc of its own, or the band would cut it.
    if (l > step) put(b, before + l);
    before += l;
  });
  if (!closed) put(line.at(-1)!, total);
  const batches: VectorPolygon[] = [];
  for (let i = 0; i < out.length; i += UNION_BATCH)
    batches.push(...regionBoolean(out.slice(i, i + UNION_BATCH), [], "union"));
  return batches;
}

const wallPaths = (doc: VectorCityDocument) => Object.values(doc.paths).filter(p => p.role === "wall");

/**
 * The period's clearance on both sides of every wall, in overlapping pieces: never narrower than the clearance, round at
 * the wall's corners, and swelling gently before a gate whose approach asks for more.
 */
export function wallClearanceBand(doc: VectorCityDocument): VectorPolygon[] {
  const walls = wallPaths(doc);
  if (!walls.length) return [];
  const { bands } = vectorApproachBands(doc),
    usual = bands.filter(b => b.profile !== "frontier"),
    clearances = (usual.length ? usual : bands).map(b => b.clearance),
    least = clearances.length
      ? Math.min(...clearances)
      : standardGlacisMeters(doc.context.historicalPeriod, doc.recipe.seed),
    wide = bands
      .filter(b => b.clearance > least + 0.5 && b.points.length > 0)
      .map(b => ({ gate: b.points[0], more: b.clearance - least }));
  return walls.flatMap(path =>
    groundAlong(path, `${doc.recipe.seed}:wall-ground`, DISC_STEP_METERS.clearance, (p, drift) => {
      const swell = wide.reduce((most, { gate, more }) => {
        // Full within a few metres of the gate, gone at four times what it adds.
        const t = Math.min(1, Math.max(0, Math.hypot(p[0] - gate[0], p[1] - gate[1]) - 6) / (more * 4));
        return Math.max(most, more * (0.5 + 0.5 * Math.cos(t * Math.PI)));
      }, 0);
      return Math.max(least * (1 + DRIFT_SHARE * drift), least + swell);
    })
  );
}

/** Ground that feet and carts keep bare: along the foot of each wall and before the gates, in overlapping pieces. */
export function troddenWallGround(doc: VectorCityDocument): VectorPolygon[] {
  return [
    ...wallPaths(doc).flatMap(path =>
      groundAlong(
        path,
        `${doc.recipe.seed}:wall-foot`,
        DISC_STEP_METERS.foot,
        (_, drift) =>
          Math.max(path.width.leftMeters, path.width.rightMeters) +
          FOOT_METERS.least +
          (FOOT_METERS.most - FOOT_METERS.least) * drift
      )
    ),
    ...vectorApproachBands(doc).bands.flatMap(({ points, clearance, groupId }) =>
      // The bands' points lie about 2 m apart; the trodden ground narrows along the road.
      clearance > 0
        ? points.slice(0, Math.floor(clearance / 2)).flatMap((p, i, { length }) => {
            const wander = growthRandom(`${doc.recipe.seed}:gate-ground:${groupId}:${i >> 1}`);
            return i % 2 ? [] : [disc(p, GATE_METERS * (1 - (0.75 * i) / length) * (0.85 + 0.3 * wander))];
          })
        : []
    )
  ];
}
