import { describe, expect, it } from "vitest";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import type { RoadsideArm, RoadsideVillagePlan } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/geometry";
import { LANE_CLEARANCE_METERS } from "./frame";
import { VILLAGE_TOFT_PROFILE } from "./profiles";
import { planRoadsideBlocks } from "./roadsideBlocks";

const line = (to: Point, steps = 40): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => [(to[0] * i) / steps, (to[1] * i) / steps] as Point);
/** An arc of radius `r` from the centre, bending through `degrees`. */
const arc = (r: number, degrees: number, steps = 60): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((degrees * Math.PI) / 180) * (i / steps);
    return [r * Math.sin(a), r - r * Math.cos(a)] as Point;
  });
const reach = VILLAGE_TOFT_PROFILE.armMeters.max + 50;
const through: RoadsideArm[] = [
  { id: "e", points: line([reach, 0]) },
  { id: "w", points: line([-reach, 0]) }
];
const crossroads: RoadsideArm[] = [
  ...through,
  { id: "n", points: line([0, reach]) },
  { id: "s", points: line([0, -reach]) }
];

const corner = (a: Point, b: Point, c: Point) => {
  const u = [a[0] - b[0], a[1] - b[1]],
    v = [c[0] - b[0], c[1] - b[1]];
  return (Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]))) * 180) / Math.PI;
};
const rectangular = (ring: Point[]) =>
  ring.length === 4 && ring.every((p, i) => Math.abs(corner(ring[(i + 3) % 4], p, ring[(i + 1) % 4]) - 90) < 0.5);

/** Sample points strictly inside two blocks, or inside a block and on a road's surface. */
function conflicts(plan: RoadsideVillagePlan, arms: RoadsideArm[], streetHalfMin: number): number {
  let hits = 0;
  for (const block of plan.blocks) {
    const xs = block.ring.map(p => p[0]),
      ys = block.ring.map(p => p[1]);
    for (let x = Math.min(...xs) + 0.37; x < Math.max(...xs); x += 2)
      for (let y = Math.min(...ys) + 0.41; y < Math.max(...ys); y += 2) {
        const p: Point = [x, y];
        if (!pointInPolygon(p, block.ring)) continue;
        if (plan.blocks.some(b => b !== block && pointInPolygon(p, b.ring))) hits++;
        if (arms.some(a => nearestOnPolyline(p, a.points).dist < streetHalfMin - 0.01)) hits++;
      }
  }
  return hits;
}

const streetHalfMin = VILLAGE_TOFT_PROFILE.streetMeters[0] / 2;

describe("planRoadsideBlocks", () => {
  it("lays rectangular blocks of tofts on both sides of a road, nearest the centre first", () => {
    const plan = planRoadsideBlocks({ seed: "v1-through", arms: through, need: 24 });
    expect(plan.shortfall).toBe(0);
    expect(plan.plots).toBe(24);
    expect(plan.blocks.every(b => b.tier === 1 && rectangular(b.ring))).toBe(true);
    expect(plan.blocks.flatMap(b => b.plots).every(p => rectangular(p.ring) && p.undivided)).toBe(true);
    expect(new Set(plan.blocks.map(b => `${b.armId}:${b.side}`)).size).toBe(4);
    // A small village stays within the first reach of its roads.
    for (const plot of plan.blocks.flatMap(b => b.plots))
      expect(Math.max(...plot.ring.map(p => Math.abs(p[0])))).toBeLessThan(VILLAGE_TOFT_PROFILE.armMeters.first + 1);
    expect(conflicts(plan, through, streetHalfMin)).toBe(0);
    // Every block has a cross lane before it and a back lane behind it.
    expect(plan.lanes.filter(l => l.kind === "cross")).toHaveLength(plan.blocks.length);
    for (const block of plan.blocks) {
      const back = plan.lanes.filter(l => l.kind === "back" && l.armId === block.armId && l.side === block.side);
      const [a, b] = block.front,
        cx = block.ring.reduce((n, p) => n + p[0], 0) / 4,
        cy = block.ring.reduce((n, p) => n + p[1], 0) / 4,
        rear: Point = [2 * cx - (a[0] + b[0]) / 2, 2 * cy - (a[1] + b[1]) / 2];
      // The lane keeps a hair off the plots (`LANE_CLEARANCE_METERS`).
      expect(
        back.some(l => nearestOnPolyline(rear, l.points).dist <= l.widthMeters / 2 + LANE_CLEARANCE_METERS + 1e-6)
      ).toBe(true);
    }
    expect(planRoadsideBlocks({ seed: "v1-through", arms: through, need: 24 })).toEqual(plan);
  });

  it("keeps blocks rectangular and off the road and each other along a bending road", () => {
    const arms: RoadsideArm[] = [
      { id: "bend", points: arc(300, 120) },
      { id: "straight", points: line([-reach, 0]) }
    ];
    const plan = planRoadsideBlocks({ seed: "v1-bend", arms, need: 150 });
    expect(plan.blocks.length).toBeGreaterThan(4);
    expect(plan.blocks.every(b => rectangular(b.ring))).toBe(true);
    expect(conflicts(plan, arms, streetHalfMin)).toBe(0);
  });

  it("lays both sides of a straight road whose second leg starts at a point near the centre", () => {
    // ce-meshless-fmg-20261204: FMG's bank-graph roads carry a gate point on the town's reserved circle. The leg past
    // it runs a few centimetres off the eased chord with no vertex beside the blocks; every block on that side was
    // refused as touching the road, and the side stayed empty.
    const end: Point = [750, -680.4];
    const gated: RoadsideArm[] = [{ id: "gated", points: [[0, 0], [74.1, -67.2], end] }];
    const straight: RoadsideArm[] = [{ id: "gated", points: [[0, 0], end] }];
    const gatedPlan = planRoadsideBlocks({ seed: "v1-gate", arms: gated, need: 300 });
    const straightPlan = planRoadsideBlocks({ seed: "v1-gate", arms: straight, need: 300 });
    expect(gatedPlan.shortfall).toBe(straightPlan.shortfall);
    for (const side of ["left", "right"])
      expect(gatedPlan.blocks.filter(b => b.side === side && b.tier === 1).length).toBeGreaterThan(2);
    expect(conflicts(gatedPlan, gated, streetHalfMin)).toBe(0);
  });

  it("lays both sides of a road at a slant to its eased chord", () => {
    // ce-meshless-fmg-20261204: burg 100 of 11-30. Past a bridge the road bends by a few metres and runs on straight;
    // the eased chord starts before the bend, so the road leaves it at a slant. Each block's front kept the road's
    // half width off it square across, but the road came nearer the front's corner from beyond the block's end, and
    // every place along 440 m on that side was turned away.
    const arm: RoadsideArm = {
      id: "arm:fmg-branch:260:0:0",
      points: [
        [0, 0],
        [-96.114, -227.23],
        [-105.941, -229.083],
        [-111.578, -230.146],
        [-121.405, -231.999],
        [-131.231, -233.852],
        [-137.71, -234.508],
        [-144.205, -234.05],
        [-150.528, -232.492],
        [-542.098, -99.642],
        [-550.141, -97.639],
        [-558.404, -96.991],
        [-566.66, -97.718],
        [-750, -129.334]
      ]
    };
    const plan = planRoadsideBlocks({ seed: "202611300100", arms: [arm], need: 399 });
    // Before, the left side stopped at 270 m west and took up again past 540 m.
    for (const side of ["left", "right"])
      expect(
        plan.blocks.filter(b => b.side === side && b.tier === 1 && b.ring.some(p => p[0] < -300 && p[0] > -500)).length
      ).toBeGreaterThan(1);
    expect(conflicts(plan, [arm], streetHalfMin)).toBe(0);
  });

  it("keeps clear of obstacles", () => {
    const river: Point[] = [
      [60, -300],
      [90, -300],
      [90, 300],
      [60, 300]
    ];
    const plan = planRoadsideBlocks({ seed: "v1-river", arms: through, need: 60, obstacles: [river] });
    expect(plan.shortfall).toBe(0);
    for (const block of plan.blocks) expect(block.ring.every(p => p[0] <= 60 + 1e-6 || p[0] >= 90 - 1e-6)).toBe(true);
  });

  // Plan §5.6: 3,000 people (667 dwellings) fit a crossroads village; a road ending at the village reaches its limit.
  it("houses 3,000 people at a crossroads by splitting tofts and a second row, and reports a dead-end road short", () => {
    const cross = planRoadsideBlocks({ seed: "v1-cross", arms: crossroads, need: 667 });
    expect(cross.shortfall).toBe(0);
    expect(cross.blocks.some(b => b.tier === 2)).toBe(true);
    expect(cross.blocks.flatMap(b => b.plots).some(p => !p.undivided)).toBe(true);
    expect(
      cross.blocks.flatMap(b => b.plots).every(p => p.frontageMeters >= VILLAGE_TOFT_PROFILE.minFrontageMeters - 1e-6)
    ).toBe(true);
    expect(cross.blocks.every(b => rectangular(b.ring))).toBe(true);
    expect(conflicts(cross, crossroads, streetHalfMin)).toBe(0);
    const single = planRoadsideBlocks({ seed: "v1-single", arms: through.slice(0, 1), need: 667 });
    expect(single.shortfall).toBeGreaterThan(0);
    expect(single.reasons).toEqual(["village-capacity"]);
  });

  it("takes a village lane's plots only once its road can take no more, counting its road distance from the branch", () => {
    // ce-meshless-fmg-20261204 (the user's decision 2026-12-05): a dead-end village takes lanes square to its road.
    const road = through.slice(0, 1),
      lanes: RoadsideArm[] = [
        { id: "lane-n", points: line([60, 600]).map(p => [60, p[1]] as Point), lane: true, from: 60 },
        { id: "lane-s", points: line([60, -600]).map(p => [60, p[1]] as Point), lane: true, from: 60 }
      ],
      alone = planRoadsideBlocks({ seed: "lanes", arms: road, need: 100000 }).dwellings;
    // Fewer than the road takes: no lane holds a plot.
    const small = planRoadsideBlocks({ seed: "lanes", arms: [...road, ...lanes], need: 200 });
    expect(small.shortfall).toBe(0);
    expect(small.blocks.filter(b => b.armId.startsWith("lane"))).toHaveLength(0);
    // More than the road alone takes: the lanes take the rest, nearest the road first.
    const large = planRoadsideBlocks({ seed: "lanes", arms: [...road, ...lanes], need: alone + 60 });
    expect(large.shortfall).toBe(0);
    const onLanes = large.blocks.filter(b => b.armId.startsWith("lane"));
    expect(onLanes.length).toBeGreaterThan(0);
    // The lanes are laid after both rows of the road: the road keeps most of what it took alone (it gives up the
    // ground the lanes cross), and the lanes run only as far as the rest needs, not their whole 600 m.
    expect(large.blocks.filter(b => b.armId === "e").reduce((n, b) => n + b.plots.length, 0)).toBeGreaterThan(
      alone * 0.85
    );
    expect(Math.max(...onLanes.flatMap(b => b.ring.map(p => Math.abs(p[1]))))).toBeLessThan(450);
    expect(conflicts(large, [...road, ...lanes], streetHalfMin)).toBe(0);
  });
});
