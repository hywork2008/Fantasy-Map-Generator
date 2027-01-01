import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** The stretches of a Japanese town's moat and of a dry one (`digSogamae`, docs/plan/ce-meshless-japanese-plot-patterns.md
 * §5.8). The town lies on the left of each. */
export const SOGAMAE_PREFIX = "auto-moat:sogamae:";
export const SOGAMAE_DITCH_PREFIX = "auto-ditch:sogamae:";
/** The bank inside it, from the moat's edge. */
export const SOGAMAE_BANK_METERS = { from: 0.5, to: 4, height: 1.8 } as const;

export interface SogamaeStretch {
  id: string;
  line: Point[];
  halfWidth: number;
  dry: boolean;
}
export const sogamaeStretches = (doc: Pick<VectorCityDocument, "paths" | "environment">): SogamaeStretch[] => [
  ...Object.values(doc.paths)
    .filter(p => p.id.startsWith(SOGAMAE_PREFIX))
    .map(p => ({ id: p.id, line: samplePath(p).map(s => s.point), halfWidth: p.width.leftMeters, dry: false })),
  ...(doc.environment?.relief?.earthworks ?? []).flatMap(w =>
    w.kind === "ditch" && w.id.startsWith(SOGAMAE_DITCH_PREFIX)
      ? [{ id: w.id, line: w.line, halfWidth: w.widthMeters / 2, dry: true }]
      : []
  )
];

/** The strip between two distances to the left of a line. */
export function bandBeside(line: readonly Point[], from: number, to: number): Point[] {
  const normal = (a: Point, b: Point): Point => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    },
    at = (d: number): Point[] =>
      line.map((p, i) => {
        const n0 = i ? normal(line[i - 1], p) : normal(p, line[i + 1]),
          n1 = i < line.length - 1 ? normal(p, line[i + 1]) : n0,
          k = d / Math.max(0.3, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
        return [p[0] + (n0[0] + n1[0]) * k, p[1] + (n0[1] + n1[1]) * k];
      });
  return [...at(from), ...at(to).reverse()];
}

/** Its bank, and its bed where that holds no water, piece by piece: no house or field lies on them. */
export const sogamaeReservations = (doc: VectorCityDocument): VectorPolygon[] =>
  sogamaeStretches(doc).flatMap(({ line, halfWidth, dry }) =>
    line.slice(1).map((b, i) => ({
      outer: bandBeside([line[i], b], dry ? -halfWidth : halfWidth, halfWidth + SOGAMAE_BANK_METERS.to),
      holes: []
    }))
  );
