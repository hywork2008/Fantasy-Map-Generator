import { describe, expect, it } from "vitest";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import { earthBanks } from "./earthBanks";

const path = (id: string, role: VectorPath["role"], half: number, points: Point[]) => ({
  id,
  role,
  width: { leftMeters: half, rightMeters: half, stations: [] },
  source: {
    kind: "curve",
    closed: false,
    segments: points.slice(1).map((to, i) => ({ id: `segment:${i}`, kind: "line", from: points[i], to }))
  }
});

/** A town north of its moat, which turns north at its east end and leaves a gap for a road aslant. */
const town = () =>
  ({
    paths: Object.fromEntries(
      [
        path("auto-moat:sogamae:0", "river", 3, [
          [-60, 0],
          [-8, 0]
        ]),
        path("auto-moat:sogamae:1", "river", 3, [
          [12, 0],
          [60, 0],
          [60, 50]
        ]),
        path("input-road:0", "road", 2.5, [
          [-20, 60],
          [20, -60]
        ]),
        // The town's outer street, and one that ends at it.
        path("auto-street:0", "road", 2.75, [
          [-60, 15],
          [45, 15]
        ]),
        path("auto-street:1", "road", 2.75, [
          [30, 15],
          [30, 60]
        ])
      ].map(p => [p.id, p])
    ),
    connections: { bridges: {}, gates: {}, nodes: {}, edges: {} },
    site: { water: [] }
  }) as unknown as VectorCityDocument;

describe("the banks and gates of a sogamae (docs/plan/ce-meshless-japanese-plot-patterns.md §5.8)", () => {
  const doc = town(),
    { banks, gates } = earthBanks(doc),
    road: Point[] = [
      [-20, 60],
      [20, -60]
    ];

  it("raises a sloping bank on the town's side, unbroken round a corner and clear of the road", () => {
    expect(banks).toHaveLength(2);
    for (const { sections } of banks)
      for (const { points, heights } of sections) {
        expect(Math.max(...heights)).toBe(heights[heights.length >> 1]);
        expect(heights[0]).toBeLessThan(0);
        expect(heights.at(-1)).toBeLessThan(0);
        for (const p of points) {
          expect(p[1]).toBeGreaterThan(3);
          expect(p[0]).toBeLessThan(57);
          expect(nearestOnPolyline(p, road).dist).toBeGreaterThan(2.5);
        }
      }
    // No section folds back on the one before it, at the corner least of all.
    const { sections } = banks[1];
    for (let i = 1; i < sections.length; i++)
      for (const k of [0, 6]) {
        const [a, b] = [sections[i - 1].points, sections[i].points],
          on = [b[3][0] - a[3][0], b[3][1] - a[3][1]];
        expect((b[k][0] - a[k][0]) * on[0] + (b[k][1] - a[k][1]) * on[1]).toBeGreaterThan(0);
      }
  });

  it("sets one gate square across the road that leaves, and none on the streets within", () => {
    const kido = gates.filter(g => g.part === "jp.kido");
    expect(kido).toHaveLength(1);
    const [{ center, angle }] = kido,
      front: Point = [Math.sin(angle), -Math.cos(angle)],
      l = Math.hypot(40, 120);
    expect(nearestOnPolyline(center, road).dist).toBeLessThan(0.01);
    // It faces out along the road, its leaves open into the town.
    expect(front[0]).toBeCloseTo(40 / l);
    expect(front[1]).toBeCloseTo(-120 / l);
    // Fences run from both posts to the banks.
    expect(gates.filter(g => g.part === "jp.plot-fence.boards").length).toBeGreaterThanOrEqual(2);
  });
});
