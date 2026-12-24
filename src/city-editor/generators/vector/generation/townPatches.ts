import {
  clipPolygonToRect,
  isSimplePolygon,
  nearestOnPolyline,
  pointInPolygon,
  polygonArea,
  polygonCentroid
} from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import {
  containsRegion,
  indexedContains,
  regionArea,
  regionBoolean
} from "@/city-editor/generators/vector/geometry/regions";
import { computeVoronoiCells } from "@/city-editor/generators/voronoi";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/**
 * The land of an unwalled town (docs/plan/ce-meshless-unwalled-irregular-town.md §5.2–§5.3): uneven polygons, small at
 * the centre and larger outward, whose edges run along the main roads and the rivers. The town takes whole polygons,
 * the cheapest next to those it holds, until it has the land it needs, so its edge is theirs and never a circle's.
 */
export interface TownPatch {
  /** Outline with vertices shared with its neighbours. */
  ring: Point[];
  centre: Point;
  /** The patch without the land of another bank it reaches over the water. */
  land: VectorPolygon[];
  /** Dry land not reserved, in m². */
  areaMeters2: number;
  /** Rank in which the town took the patch, from its centre. */
  order: number;
  /** Indices, among the town's patches, sharing an edge. */
  neighbours: number[];
  /** An edge of it is open country. */
  rim: boolean;
  /** An edge of it lies on a main road. */
  onRoad: boolean;
}
export interface TownPatchPlan {
  patches: TownPatch[];
  /** Streets between the town's patches, main roads left out. */
  streets: [Point, Point][];
  /** Land beside the main roads just beyond the town, for the row of houses there (§5.6). */
  roadside: VectorPolygon[];
}
export interface TownPatchInput {
  seed: string;
  hub: Point;
  /** Main roads already laid, as polylines. */
  roads: readonly Point[][];
  /** River centre lines. */
  rivers: readonly { points: Point[]; halfWidth: number }[];
  water: VectorPolygon[];
  /** The water a port's quays are built on: the streets leave its shore to them. */
  quaySide?: VectorPolygon[];
  /** Ground already reserved (a castle's). */
  reserved: VectorPolygon[];
  /** Dry land the town needs, in m². */
  areaMeters2: number;
  /** How steep the ground is at a point (rise over run), on relief. */
  gradeAt?: (p: Point) => number;
  /** Half the map's side: no patch reaches beyond. */
  halfExtentMeters: number;
  /** Half the side of the map shown, about the origin, when the town is laid out on a wider range: the town keeps to it
   * while it has room. */
  shownHalfMeters?: number;
}

/** Spacing of the patches at the centre, and its growth with the distance from it. */
const PATCH_METERS = 50;
const PATCH_GROWTH = 0.0016;
/** Pairs of sites across a road or a river stand this share of the spacing either side, so an edge runs along it. */
const PAIR_OFFSET: readonly [number, number] = [0.42, 0.56];
/** Sites round the roads' meeting: this share of the spacing from it, none in a sector narrower than the first angle,
 * and about one to the second. */
const HUB_SITE_SHARE = 0.58;
const MIN_HUB_SECTOR = Math.PI / 5;
const MAX_HUB_SECTOR = Math.PI * 0.75;
/** Vertices closer than this become one; one this close to a main road moves onto it. */
const WELD_METERS = 9;
const HUB_WELD_METERS = 14;
/** A patch on a main road is taken as if nearer by this factor; one across the river as if this much farther. */
const ROAD_PULL = 0.72;
const BANK_PENALTY_METERS = 70;
/** Ground steeper than this puts a patch off, as if farther by so many metres for each unit of grade past it. */
const EASY_GRADE = 0.1;
const GRADE_PENALTY_METERS = 600;
/** A patch this steep holds hardly a house (`UNBUILDABLE_GROUND_SLOPE`, 0.35). */
const STEEPEST_GRADE = 0.3;
const STEEP_PENALTY_METERS = 300;
/** One reaching past the map shown, as if this much farther: what is built there is lost to the city. */
const OFF_MAP_PENALTY_METERS = 150;
/** Unevenness of the town's edge: each patch's cost varies by up to this share either way. */
const EDGE_NOISE = 0.15;
/** Share of its land a patch with a side on the open country counts for: its houses keep to its streets (§5.6). */
const EDGE_LAND_SHARE = 0.85;
/** The row beyond the town reaches out this far, and this share of the town's radius, more or less by `ROADSIDE_NOISE`. */
const ROADSIDE_METERS = 40;
const ROADSIDE_SHARE = 0.35;
const ROADSIDE_NOISE = 0.5;
const MIN_PATCH_M2 = 500;
/** A patch mostly in the water is no block, but a strip of shore is: a port stands on it. */
const LEAST_DRY_SHARE = 0.12;
/** A street keeps this far off the water and reserved ground. */
const STREET_CLEARANCE_METERS = 4;
/** Room for a port's quays, yards and cart paths between its water and the first street. */
const QUAY_SIDE_METERS = 26;
const MIN_STREET_METERS = 8;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const midpoint = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Points along a polyline at the steps `step` gives, with the unit normal there. */
function* along(line: readonly Point[], step: () => number): Generator<{ p: Point; n: Point }> {
  let run = 0,
    next = step() / 2;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      l = distance(a, b);
    if (l < 1e-9) continue;
    for (; next <= run + l; next += step()) {
      const t = (next - run) / l;
      yield {
        p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        n: [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]
      };
    }
    run += l;
  }
}

function patchSites(input: TownPatchInput, half: number, spacing: (p: Point) => number): Point[] {
  const rng = makeRng(`${input.seed}:town-patches`),
    sites: Point[] = [],
    clear = (p: Point, share: number) => {
      const s = spacing(p) * share;
      return sites.every(q => Math.abs(q[0] - p[0]) >= s || Math.abs(q[1] - p[1]) >= s || distance(q, p) >= s);
    },
    lines = [
      ...input.roads.map(points => ({ points, halfWidth: 0 })),
      ...input.rivers.map(r => ({ points: r.points, halfWidth: r.halfWidth }))
    ],
    gapTo = (p: Point) => Math.min(Infinity, ...lines.map(l => nearestOnPolyline(p, l.points).dist - l.halfWidth));
  // Round the roads' meeting, sites equally far from it: it is a corner of the blocks there, one or two of them to
  // each sector between two roads.
  const bearings = input.roads
    .flatMap(r => {
      const ends = [
        [r[0], r[1]],
        [r.at(-1)!, r.at(-2)!]
      ];
      return ends.flatMap(([at, next]) =>
        distance(at, input.hub) < 1 ? [Math.atan2(next[1] - at[1], next[0] - at[0])] : []
      );
    })
    .sort((a, b) => a - b);
  bearings.forEach((a, i) => {
    const sector = (bearings[(i + 1) % bearings.length] - a + 4 * Math.PI) % (2 * Math.PI) || 2 * Math.PI,
      count = sector < MIN_HUB_SECTOR ? 0 : Math.max(1, Math.round(sector / MAX_HUB_SECTOR));
    for (let k = 0; k < count; k++) {
      const at = a + (sector * (k + 0.5)) / count,
        reach = spacing(input.hub) * HUB_SITE_SHARE;
      sites.push([input.hub[0] + Math.cos(at) * reach, input.hub[1] + Math.sin(at) * reach]);
    }
  });
  for (const line of lines)
    for (const { p, n } of along(line.points, () => spacing(input.hub) * rng.range(0.75, 1.2))) {
      const reach = spacing(p),
        offset = line.halfWidth + reach * rng.range(...PAIR_OFFSET);
      if (Math.max(Math.abs(p[0]), Math.abs(p[1])) > half + reach) continue;
      const pair: Point[] = [
        [p[0] + n[0] * offset, p[1] + n[1] * offset],
        [p[0] - n[0] * offset, p[1] - n[1] * offset]
      ];
      // Both or neither: one alone would pull the edge off the line. Another road nearer than its own takes the place.
      if (pair.every(q => clear(q, 0.6) && gapTo(q) >= reach * 0.3)) sites.push(...pair);
    }
  const side = 2 * (half + spacing(input.hub)),
    tries = Math.ceil((side / spacing(input.hub)) ** 2) * 14;
  for (let i = 0; i < tries; i++) {
    const p: Point = [rng.range(-side / 2, side / 2), rng.range(-side / 2, side / 2)];
    if (clear(p, 0.88) && gapTo(p) >= spacing(p) * 0.42) sites.push(p);
  }
  return sites;
}

export function planTownPatches(input: TownPatchInput): TownPatchPlan {
  const { hub, roads, shownHalfMeters: shown } = input,
    radius = Math.sqrt(input.areaMeters2 / Math.PI),
    half = Math.min(input.halfExtentMeters, radius * 2.4 + 60),
    local = (p: Point): Point => [p[0] - hub[0], p[1] - hub[1]],
    centred: TownPatchInput = {
      ...input,
      roads: roads.map(r => r.map(local)),
      rivers: input.rivers.map(r => ({ ...r, points: r.points.map(local) })),
      hub: [0, 0]
    },
    sites = patchSites(centred, half, p => PATCH_METERS * (0.88 + PATCH_GROWTH * Math.hypot(p[0], p[1]))).map(
      (p): Point => [p[0] + hub[0], p[1] + hub[1]]
    ),
    mapBox = { minX: hub[0] - half, minY: hub[1] - half, maxX: hub[0] + half, maxY: hub[1] + half },
    guard = Array.from({ length: 48 }, (_, i): Point => {
      const a = (i * Math.PI) / 24;
      return [hub[0] + Math.cos(a) * half * 3, hub[1] + Math.sin(a) * half * 3];
    }),
    raw = computeVoronoiCells([...sites, ...guard]);

  // One shared vertex for corners a few metres apart, moved onto the main road or the roads' meeting beside it.
  const vertices: Point[] = [],
    roadVertex: boolean[] = [],
    weld = (p: Point): number => {
      const known = vertices.findIndex(q => distance(q, p) < WELD_METERS);
      if (known >= 0) return known;
      let at = p,
        onRoad = false;
      if (distance(p, hub) < HUB_WELD_METERS) {
        at = [...hub];
        onRoad = true;
      } else {
        const near = roads.map(r => nearestOnPolyline(p, r)).sort((a, b) => a.dist - b.dist)[0];
        if (near && near.dist < WELD_METERS) {
          at = near.point;
          onRoad = true;
        }
      }
      const same = vertices.findIndex(q => distance(q, at) < (onRoad ? WELD_METERS / 2 : 1e-6));
      if (same >= 0) return same;
      // Whole tenths of a millimetre: the same corners whatever order the roads are read in.
      vertices.push([Math.round(at[0] * 1e4) / 1e4 || 0, Math.round(at[1] * 1e4) / 1e4 || 0]);
      roadVertex.push(onRoad);
      return vertices.length - 1;
    };
  const box: VectorPolygon = {
      outer: [
        [mapBox.minX, mapBox.minY],
        [mapBox.maxX, mapBox.minY],
        [mapBox.maxX, mapBox.maxY],
        [mapBox.minX, mapBox.maxY]
      ],
      holes: []
    },
    banks = input.water.length ? regionBoolean([box], input.water, "difference") : [box],
    hubBank = Math.max(
      0,
      banks.findIndex(b => containsRegion([b], hub))
    );
  interface Cell {
    corners: number[];
    ring: Point[];
    centre: Point;
    land: VectorPolygon[];
    area: number;
    bank: number;
  }
  const cells: (Cell | undefined)[] = sites.map((_, i) => {
    const corners = clipPolygonToRect(raw[i].polygon, mapBox)
      .map(weld)
      .filter((v, k, all) => v !== all[(k + 1) % all.length]);
    if (corners.length < 3 || new Set(corners).size !== corners.length) return undefined;
    const ring = corners.map(v => vertices[v]);
    if (!isSimplePolygon(ring)) return undefined;
    const whole: VectorPolygon = { outer: polygonArea(ring) < 0 ? [...ring].reverse() : ring, holes: [] };
    if (regionArea(whole) < MIN_PATCH_M2) return undefined;
    if (!input.water.length && !input.reserved.length)
      return { corners, ring, centre: polygonCentroid(ring), land: [whole], area: regionArea(whole), bank: 0 };
    const share = banks.map(b => regionBoolean([whole], [b], "intersection").reduce((n, p) => n + regionArea(p), 0)),
      bank = share.indexOf(Math.max(...share)),
      others = banks.filter((_, k) => k !== bank && share[k] > 1e-3),
      land = others.length ? regionBoolean([whole], others, "difference") : [whole],
      dry = regionBoolean(land, [...input.water, ...input.reserved], "difference");
    return {
      corners,
      ring,
      centre: dry.length
        ? polygonCentroid(dry.reduce((a, b) => (regionArea(a) > regionArea(b) ? a : b)).outer)
        : polygonCentroid(ring),
      land,
      area: dry.reduce((n, p) => n + regionArea(p), 0),
      bank
    };
  });

  const edgeKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`),
    sharing = new Map<string, number[]>();
  cells.forEach((c, i) => {
    c?.corners.forEach((v, k) => {
      const key = edgeKey(v, c.corners[(k + 1) % c.corners.length]);
      sharing.set(key, [...(sharing.get(key) ?? []), i]);
    });
  });
  const neighbours = cells.map((c, i) =>
      c
        ? [
            ...new Set(
              c.corners.flatMap((v, k) =>
                (sharing.get(edgeKey(v, c.corners[(k + 1) % c.corners.length])) ?? []).filter(j => j !== i)
              )
            )
          ]
        : []
    ),
    alongRoad = (a: number, b: number) =>
      roadVertex[a] &&
      roadVertex[b] &&
      roads.some(r => nearestOnPolyline(midpoint(vertices[a], vertices[b]), r).dist < 4),
    onRoad = cells.map(
      c =>
        !!c &&
        (c.corners.some((v, k) => alongRoad(v, c.corners[(k + 1) % c.corners.length])) ||
          roads.some(r => r.some(p => pointInPolygon(p, c.ring))))
    ),
    grades = new Map<number, number>(),
    /** The mean grade of a patch's ground, at its centre and corners. */
    grade = (i: number) => {
      if (!input.gradeAt) return 0;
      let g = grades.get(i);
      if (g === undefined) {
        const at = [cells[i]!.centre, ...cells[i]!.ring];
        g = at.reduce((n, p) => n + input.gradeAt!(p), 0) / at.length;
        grades.set(i, g);
      }
      return g;
    },
    usable = (i: number) => {
      const c = cells[i];
      return !!c && c.area >= MIN_PATCH_M2 && c.area >= LEAST_DRY_SHARE * Math.abs(polygonArea(c.ring));
    },
    cost = (i: number) => {
      const c = cells[i]!,
        noise = makeRng(`${input.seed}:town-patch:${i}`)();
      return (
        distance(c.centre, hub) * (onRoad[i] ? ROAD_PULL : 1) * (1 + (2 * noise - 1) * EDGE_NOISE) +
        (c.bank === hubBank ? 0 : BANK_PENALTY_METERS) +
        Math.max(0, grade(i) - EASY_GRADE) * GRADE_PENALTY_METERS +
        (grade(i) > STEEPEST_GRADE ? STEEP_PENALTY_METERS : 0) +
        (shown !== undefined && c.ring.some(p => Math.max(Math.abs(p[0]), Math.abs(p[1])) > shown)
          ? OFF_MAP_PENALTY_METERS
          : 0)
      );
    };

  // The cheapest patch beside the town, until it holds its land.
  const taken: number[] = [],
    inTown = new Set<number>(),
    frontier = new Map<number, number>(),
    start = cells
      .map((c, i) => ({ i, d: c && usable(i) && c.bank === hubBank ? distance(c.centre, hub) : Infinity }))
      .sort((a, b) => a.d - b.d)[0];
  if (!start || start.d === Infinity) throw new Error("town-patches");
  frontier.set(start.i, 0);
  /** What the town holds, its edge counted for the houses it keeps. */
  const held = () =>
    taken.reduce(
      (n, i) => n + cells[i]!.area * (neighbours[i].some(j => !inTown.has(j) && usable(j)) ? EDGE_LAND_SHARE : 1),
      0
    );
  const take = (i: number) => {
    frontier.delete(i);
    taken.push(i);
    inTown.add(i);
    for (const j of neighbours[i])
      if (!inTown.has(j) && !frontier.has(j) && usable(j)) {
        // The town reaches another bank along a road over the bridge, not by a patch facing it across the water.
        if (cells[j]!.bank !== cells[i]!.bank && !(onRoad[i] && onRoad[j])) continue;
        frontier.set(j, cost(j));
      }
  };
  while (frontier.size && held() < input.areaMeters2)
    take([...frontier].reduce((a, b) => (b[1] < a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a))[0]);
  // No open country inside the town.
  for (let i = 0; i < cells.length; i++)
    if (!inTown.has(i) && usable(i) && neighbours[i].length && neighbours[i].every(j => inTown.has(j))) take(i);

  // Beyond the town, the patches beside its main roads, one after another out along them.
  const roadside: number[] = [],
    edge = taken.flatMap(i => cells[i]!.corners.map(v => vertices[v]));
  for (const queue = taken.filter(i => onRoad[i]), seen = new Set(queue); queue.length; ) {
    const i = queue.shift()!;
    for (const j of neighbours[i]) {
      if (seen.has(j) || inTown.has(j) || !onRoad[j] || !usable(j)) continue;
      seen.add(j);
      const reach =
        (ROADSIDE_METERS + ROADSIDE_SHARE * radius) *
        (1 + (2 * makeRng(`${input.seed}:town-roadside:${j}`)() - 1) * ROADSIDE_NOISE);
      if (Math.min(...edge.map(p => distance(p, cells[j]!.centre))) > reach) continue;
      roadside.push(j);
      queue.push(j);
    }
  }

  // The streets run between the town's patches. A stretch cut off from the main roads is joined to them along the
  // town's edge.
  const dryStreet = indexedContains([...input.water, ...input.reserved]),
    within = (p: Point, land: VectorPolygon[], gap: number) =>
      land.some(w => [w.outer, ...w.holes].some(r => nearestOnPolyline(p, [...r, r[0]]).dist < gap)),
    wet = (p: Point) =>
      dryStreet(p) ||
      within(p, [...input.water, ...input.reserved], STREET_CLEARANCE_METERS) ||
      within(p, input.quaySide ?? [], QUAY_SIDE_METERS),
    /** The longest dry run of an edge, or none. */
    dryRun = (a: Point, b: Point): [Point, Point] | undefined => {
      const n = Math.max(2, Math.ceil(distance(a, b) / 2)),
        at = (k: number): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      let best: [number, number] | undefined,
        from = -1;
      for (let k = 0; k <= n + 1; k++) {
        const ok = k <= n && !wet(at(k));
        if (ok && from < 0) from = k;
        if (!ok && from >= 0) {
          if (!best || k - 1 - from > best[1] - best[0]) best = [from, k - 1];
          from = -1;
        }
      }
      if (!best) return undefined;
      const run: [Point, Point] = [best[0] === 0 ? a : at(best[0]), best[1] === n ? b : at(best[1])];
      return distance(...run) >= MIN_STREET_METERS ? run : undefined;
    };
  const inner = new Map<string, [number, number]>(),
    outer = new Map<string, [number, number]>();
  for (const i of taken) {
    const { corners } = cells[i]!;
    corners.forEach((a, k) => {
      const b = corners[(k + 1) % corners.length],
        key = edgeKey(a, b);
      if (alongRoad(a, b)) return;
      if ((sharing.get(key) ?? []).filter(j => inTown.has(j)).length > 1) inner.set(key, [a, b]);
      else outer.set(key, [a, b]);
    });
  }
  const runs = new Map<string, [Point, Point]>();
  for (const [key, [a, b]] of [...inner, ...outer]) {
    const run = dryRun(vertices[a], vertices[b]);
    if (run) runs.set(key, run);
  }
  const streets = new Map([...inner].filter(([key]) => runs.has(key))),
    // Whole edges only: a street cut short at the water joins nothing beyond.
    whole = (key: string, [a, b]: [number, number]) =>
      runs.has(key) && runs.get(key)![0] === vertices[a] && runs.get(key)![1] === vertices[b];
  const reached = () => {
    const links = new Map<number, number[]>();
    for (const [key, edge] of streets)
      if (whole(key, edge)) {
        links.set(edge[0], [...(links.get(edge[0]) ?? []), edge[1]]);
        links.set(edge[1], [...(links.get(edge[1]) ?? []), edge[0]]);
      }
    const seen = new Set(vertices.flatMap((_, v) => (roadVertex[v] ? [v] : []))),
      queue = [...seen];
    for (let v = queue.pop(); v !== undefined; v = queue.pop())
      for (const w of links.get(v) ?? [])
        if (!seen.has(w)) {
          seen.add(w);
          queue.push(w);
        }
    return seen;
  };
  for (let guard = 0; guard < 40; guard++) {
    const seen = reached(),
      cut = [...streets].find(([, [a, b]]) => !seen.has(a) && !seen.has(b));
    if (!cut) break;
    // Shortest way along any edge of the town from the cut-off street to the reached ones.
    const from = new Map<number, { v: number; key: string } | undefined>([[cut[1][0], undefined]]),
      far = new Map([[cut[1][0], 0]]),
      done = new Set<number>(),
      edges = [...inner, ...outer].filter(([key, edge]) => whole(key, edge));
    let goal: number | undefined;
    for (;;) {
      let v: number | undefined;
      for (const [w, d] of far) if (!done.has(w) && (v === undefined || d < far.get(v)!)) v = w;
      if (v === undefined) break;
      if (seen.has(v)) {
        goal = v;
        break;
      }
      done.add(v);
      for (const [key, [a, b]] of edges) {
        const w = a === v ? b : b === v ? a : undefined;
        if (w === undefined) continue;
        const d = far.get(v)! + distance(vertices[a], vertices[b]);
        if (d < (far.get(w) ?? Infinity)) {
          far.set(w, d);
          from.set(w, { v, key });
        }
      }
    }
    if (goal === undefined) {
      // A street no way reaches is not laid; its patches keep the lanes round their blocks.
      streets.delete(cut[0]);
      continue;
    }
    for (let step = from.get(goal); step; step = from.get(step.v))
      streets.set(step.key, inner.get(step.key) ?? outer.get(step.key)!);
  }

  const index = new Map(taken.map((c, k) => [c, k]));
  return {
    patches: taken.map((i, order) => {
      const c = cells[i]!;
      return {
        ring: c.ring,
        centre: c.centre,
        land: c.land,
        areaMeters2: c.area,
        order,
        neighbours: neighbours[i].flatMap(j => index.get(j) ?? []),
        rim: c.corners.some((v, k) => outer.has(edgeKey(v, c.corners[(k + 1) % c.corners.length]))),
        onRoad: onRoad[i]
      };
    }),
    streets: [...streets.keys()].map(key => runs.get(key)!),
    roadside: roadside.flatMap(i => cells[i]!.land)
  };
}
