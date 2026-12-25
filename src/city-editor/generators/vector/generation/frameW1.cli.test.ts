import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { SiteConfig } from "@/city-editor/types/contracts/siteConfig";
import type { HistoricalPeriod, Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { planPerimeterRequest } from "./perimeter";
import type { PerimeterRequest } from "./perimeterPlan/types";
import { generateVectorSkeleton } from "./pipeline";
import { generateVectorUrban, generateVectorUrbanAsync } from "./urban";

/**
 * W1 of docs/plan/ce-meshless-widened-frame.md: what changes inside a town's map when only the map grows.
 *
 * A (standalone towns): the whole generation at `frameScale` 1 and `SCALE`, as the code stands.
 * B (standalone and FMG towns): one input laid on the larger map, cropped to the smaller one, then the skeleton and
 * the urban pass on each: what is left once the input no longer depends on the map (the plan's W2), i.e. W3's work.
 *
 * Opt-in: CE_FRAME_W1_OUT=docs/analytics/ce-meshless-widened-frame-w1-20261209.json npx vitest run <this file>
 * CE_FRAME_W1_CASES=<names> picks cases, CE_FRAME_W1_SCALE the larger map's factor (default 1.5).
 */
const output = process.env.CE_FRAME_W1_OUT;
const SCALE = Number(process.env.CE_FRAME_W1_SCALE ?? 1.5);

interface StandaloneCase {
  name: string;
  seed: string;
  population: number;
  period: HistoricalPeriod;
  walls: boolean;
  wall: VectorGenerationSettings["wall"];
  rivers: SiteConfig["rivers"];
  coast: SiteConfig["coast"];
  plotFabric: PlotFabric;
}
const STANDALONE: StandaloneCase[] = [
  // The town the plan started from (temp/cs-loop/ce-vector-20261209-015351.json): a native walled site.
  {
    name: "native-walled-1b48ddr",
    seed: "1b48ddr",
    population: 5000,
    period: "lateMedieval",
    walls: true,
    wall: "organic",
    rivers: ["through"],
    coast: "none",
    plotFabric: "compact-medium-v2"
  },
  {
    name: "native-open-w1a",
    seed: "w1a",
    population: 3000,
    period: "highMedieval",
    walls: false,
    wall: "none",
    rivers: ["through"],
    coast: "none",
    plotFabric: "compact"
  },
  // A synthesized site (`synthSite`): a coast.
  {
    name: "synth-coast-walled-w1b",
    seed: "w1b",
    population: 5000,
    period: "lateMedieval",
    walls: true,
    wall: "organic",
    rivers: ["through"],
    coast: "bay",
    plotFabric: "compact"
  },
  // A synthesized site: two rivers through the town, unwalled.
  {
    name: "synth-two-rivers-open-w1c",
    seed: "w1c",
    population: 4000,
    period: "lateMedieval",
    walls: false,
    wall: "none",
    rivers: ["through", "through"],
    coast: "none",
    plotFabric: "compact"
  }
];
const FMG = ["gothengsfeld-20261012", "hiros-20261010", "obern-20261027", "dunsbole-estuary-20261027"];
const CASES = process.env.CE_FRAME_W1_CASES?.split(",") ?? [...STANDALONE.map(c => c.name), ...FMG];

type Task = { settings: VectorGenerationSettings; urban: VectorUrbanSettings };

function standaloneRequest(c: StandaloneCase, frameScale: number) {
  const settings = defaultGenerationSettings();
  settings.historicalPeriod = c.period;
  settings.facilityLayout = "population";
  settings.plotFabric = c.plotFabric;
  settings.population = defaultPopulationSettings(c.population);
  if (c.walls) settings.wallShape = c.wall as typeof settings.wallShape;
  settings.config = {
    ...settings.config,
    coast: c.coast,
    rivers: c.rivers,
    features: { ...settings.config.features, walls: c.walls, citadel: false, port: false, shanty: false }
  };
  const editorInput = {
    seed: c.seed,
    settings,
    frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
    frameScale
  };
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed: c.seed,
      targetPopulation: c.population,
      mode: "medieval-facilities",
      plotFabric: c.plotFabric,
      wall: c.wall,
      wallPicked: false
    },
    () => {
      throw new Error("no-source");
    }
  );
  return { source: request.source, task: request.task as Task };
}

async function fmgRequest(name: string, frameScale?: number) {
  const raw = (await import(`../../../data/fixtures/${name}.json`)).default;
  // The burg's own population, with the population facilities (the editor's default for an FMG city handed over).
  const request = meshlessHandoffRequest(
    JSON.stringify(raw),
    {
      facilityLayout: "population",
      population: defaultPopulationSettings(raw.descriptor.burg.population)
    },
    { frameScale }
  );
  return { source: request.source, task: request.task as Task };
}

/** The district plans' requests of an urban pass, as it hands them out. */
async function urbanRequests(skeleton: VectorCityDocument, task: Task) {
  const requests: PerimeterRequest[] = [];
  await generateVectorUrbanAsync(
    skeleton,
    task.urban,
    async request => {
      requests.push(structuredClone(request));
      return planPerimeterRequest(request);
    },
    undefined,
    { landUse: false }
  );
  return requests;
}

/** How the district plans' inputs differ: the context but the map's size, and each district's outline. */
function compareRequests(small: PerimeterRequest[], large: PerimeterRequest[]) {
  const streets = (r: PerimeterRequest[]) => r.find(q => q.kind === "streets"),
    a = streets(small),
    b = streets(large);
  if (!a || !b) return { plans: "none" };
  const { extentMeters: ea, roads: ra, ...ca } = a.context,
    { extentMeters: eb, roads: rb, ...cb } = b.context,
    jobs = new Map(b.jobs.map(j => [j.districtId, j])),
    sameJobs = a.jobs.filter(j => jobs.has(j.districtId) && same(j, jobs.get(j.districtId))).length;
  return {
    extentMeters: [ea, eb],
    sameContextButRoads: same(ca, cb),
    sameRoads: same(ra, rb),
    roads: [ra.length, rb.length],
    districts: [a.jobs.length, b.jobs.length],
    sameDistricts: sameJobs
  };
}

function generate(source: VectorCityDocument, task: Task, label: string, snapshots?: Map<string, VectorCityDocument>) {
  try {
    const skeleton = generateVectorSkeleton(source, task.settings, undefined, undefined, {
      urbanFollows: true
    }).document;
    const urban = generateVectorUrban(skeleton, task.urban, undefined, {
      landUse: false,
      ...(snapshots
        ? { inspect: (phase: string, doc: VectorCityDocument) => snapshots.set(phase, structuredClone(doc)) }
        : {})
    });
    return { skeleton, urban };
  } catch (e) {
    throw new Error(`${label}: ${(e as Error).message}`);
  }
}

// --- Cropping an input to a smaller map (what W2 will do for real). ---

/** Liang–Barsky: the part of segment a→b inside the square of half side `h`, as parameters. */
function clipSegment(a: Point, b: Point, h: number): [number, number] | undefined {
  let t0 = 0,
    t1 = 1;
  const d = [b[0] - a[0], b[1] - a[1]];
  for (const [p, q] of [
    [-d[0], a[0] + h],
    [d[0], h - a[0]],
    [-d[1], a[1] + h],
    [d[1], h - a[1]]
  ]) {
    if (p === 0) {
      if (q < 0) return undefined;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return undefined;
  }
  return [t0, t1];
}

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Each kept segment's id with the part of it kept, as parameters of the original segment. */
type Kept = Map<string, [number, number]>;
type Segment = { id: string; kind: string; from: Point; to: Point; control1?: Point; control2?: Point };

/** A segment's point at parameter t. */
function segmentAt(s: Segment, t: number): Point {
  if (s.kind !== "cubic") return lerp(s.from, s.to, t);
  const u = 1 - t,
    [a, b, c, d] = [s.from, s.control1!, s.control2!, s.to];
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]
  ];
}

/** The part of a segment between t0 and t1, its parameter affine in the original's (de Casteljau for a cubic). */
function subSegment(s: Segment, t0: number, t1: number): Segment {
  if (s.kind !== "cubic") return { ...s, from: lerp(s.from, s.to, t0), to: lerp(s.from, s.to, t1) };
  const split = (p: Point[], t: number): [Point[], Point[]] => {
    const ab = lerp(p[0], p[1], t),
      bc = lerp(p[1], p[2], t),
      cd = lerp(p[2], p[3], t),
      abc = lerp(ab, bc, t),
      bcd = lerp(bc, cd, t),
      m = lerp(abc, bcd, t);
    return [
      [p[0], ab, abc, m],
      [m, bcd, cd, p[3]]
    ];
  };
  let q: Point[] = [s.from, s.control1!, s.control2!, s.to];
  q = split(q, t0)[1];
  q = split(q, t0 >= 1 ? 0 : (t1 - t0) / (1 - t0))[0];
  return { ...s, from: q[0], control1: q[1], control2: q[2], to: q[3] };
}

/** The parameter intervals of a segment inside the square of half side `h`. */
function insideIntervals(s: Segment, h: number): [number, number][] {
  if (s.kind !== "cubic") {
    const t = clipSegment(s.from, s.to, h);
    return t && t[1] - t[0] > 1e-9 ? [t] : [];
  }
  const inside = (t: number) => {
      const p = segmentAt(s, t);
      return Math.abs(p[0]) <= h && Math.abs(p[1]) <= h;
    },
    n = 4000,
    edge = (a: number, b: number) => {
      // The crossing between a (whose side is kept) and b, to 1e-12.
      const side = inside(a);
      for (let i = 0; i < 60; i++) {
        const m = (a + b) / 2;
        if (inside(m) === side) a = m;
        else b = m;
      }
      return side ? a : b;
    },
    out: [number, number][] = [];
  let start: number | undefined = inside(0) ? 0 : undefined;
  for (let i = 1; i <= n; i++) {
    const a = (i - 1) / n,
      b = i / n;
    if (inside(a) !== inside(b)) {
      const t = edge(a, b);
      if (start === undefined) start = t;
      else {
        out.push([start, t]);
        start = undefined;
      }
    }
  }
  if (start !== undefined) out.push([start, 1]);
  return out.filter(([a, b]) => b - a > 1e-9);
}

/** An open path cut to the square: its longest piece inside, segments keeping their ids. Undefined: none inside. */
function cropPath(path: VectorPath, h: number, kept: Kept = new Map()): VectorPath | undefined {
  const source = path.source as unknown as { kind: string; closed: boolean; segments: Segment[] };
  if (source.kind !== "curve") {
    const inside = (p: Point) => Math.abs(p[0]) <= h && Math.abs(p[1]) <= h;
    return samplePath(path).every(q => inside(q.point)) ? path : undefined;
  }
  const parts = source.segments.map(s => insideIntervals(s, h));
  if (parts.every(p => p.length === 1 && p[0][0] === 0 && p[0][1] === 1)) {
    for (const s of source.segments) kept.set(s.id, [0, 1]);
    return path;
  }
  if (source.closed) return undefined;
  type Piece = Segment & { kept: [number, number] };
  const pieces: Piece[][] = [];
  let current: Piece[] = [];
  for (const [i, s] of source.segments.entries()) {
    if (!parts[i].length) {
      if (current.length) pieces.push(current);
      current = [];
      continue;
    }
    for (const t of parts[i]) {
      if (t[0] > 1e-9 && current.length) {
        pieces.push(current);
        current = [];
      }
      current.push({ ...subSegment(s, t[0], t[1]), kept: t });
      if (t[1] < 1 - 1e-9) {
        pieces.push(current);
        current = [];
      }
    }
  }
  if (current.length) pieces.push(current);
  const length = (segs: Piece[]) =>
    segs.reduce((n, s) => {
      let l = 0;
      for (let k = 1; k <= 16; k++) {
        const a = segmentAt(s, (k - 1) / 16),
          b = segmentAt(s, k / 16);
        l += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      return n + l;
    }, 0);
  const best = pieces.sort((x, y) => length(y) - length(x))[0];
  if (!best || length(best) < 1) return undefined;
  for (const s of best) kept.set(s.id, s.kept);
  return { ...path, source: { ...source, segments: best.map(({ kept: _k, ...s }) => s) } } as unknown as VectorPath;
}

function cropInput(doc: VectorCityDocument, extentMeters: number): VectorCityDocument {
  const out = structuredClone(doc),
    h = extentMeters / 2,
    square: VectorPolygon = {
      outer: [
        [-h, -h],
        [h, -h],
        [h, h],
        [-h, h]
      ],
      holes: []
    },
    inside = (p: Point) => Math.abs(p[0]) <= h && Math.abs(p[1]) <= h;
  out.frame.extentMeters = extentMeters;
  const kept = new Map<string, Kept>();
  for (const [id, path] of Object.entries(out.paths)) {
    const k: Kept = new Map(),
      cut = cropPath(path, h, k);
    if (cut) {
      out.paths[id] = cut;
      kept.set(id, k);
    } else delete out.paths[id];
  }
  // An anchor on a kept part moves with its segment's new parameters; one on a part cut away goes to the path's end
  // nearest it (a road's end at the old map's edge is its end at the new one).
  const remap = (a: CurveAnchor, snap = true): CurveAnchor | undefined => {
    const k = kept.get(a.pathId),
      path = out.paths[a.pathId];
    if (!k || !path) return undefined;
    const part = k.get(a.segmentId);
    if (part && a.t >= part[0] - 1e-9 && a.t <= part[1] + 1e-9)
      return {
        ...a,
        t: part[1] - part[0] < 1e-12 ? 0 : Math.min(1, Math.max(0, (a.t - part[0]) / (part[1] - part[0])))
      };
    if (!snap) return undefined;
    const segments = (path.source as unknown as { segments: { id: string }[] }).segments,
      ends: CurveAnchor[] = [
        { pathId: a.pathId, segmentId: segments[0].id, t: 0 },
        { pathId: a.pathId, segmentId: segments.at(-1)!.id, t: 1 }
      ],
      old = evaluateAnchor(doc.paths[a.pathId], a),
      d = (e: CurveAnchor) => {
        const q = evaluateAnchor(path, e);
        return Math.hypot(q[0] - old[0], q[1] - old[1]);
      };
    return d(ends[0]) <= d(ends[1]) ? ends[0] : ends[1];
  };
  // Nodes cut away snap to the path's end; where several meet there, the one that stood nearest it keeps the end.
  const key = (a: CurveAnchor) => `${a.pathId}|${a.segmentId}|${a.t}`,
    claim = new Map<string, { nodeId: string; d: number }>();
  for (const node of Object.values(out.connections.nodes))
    for (const a of node.anchors) {
      const b = remap(a);
      if (!b || remap(a, false)) continue;
      const q = evaluateAnchor(out.paths[b.pathId], b),
        p = evaluateAnchor(doc.paths[a.pathId], a),
        d = Math.hypot(q[0] - p[0], q[1] - p[1]),
        c = claim.get(key(b));
      if (!c || d < c.d) claim.set(key(b), { nodeId: node.id, d });
    }
  for (const [id, node] of Object.entries(out.connections.nodes)) {
    const anchors = node.anchors.flatMap(a => {
      const b = remap(a);
      if (!b) return [];
      if (!remap(a, false) && claim.get(key(b))?.nodeId !== id) return [];
      return [b];
    });
    if (!anchors.length) {
      delete out.connections.nodes[id];
      continue;
    }
    node.anchors = anchors;
    node.position = evaluateAnchor(out.paths[anchors[0].pathId], anchors[0]);
  }
  for (const [id, edge] of Object.entries(out.connections.edges)) {
    const from = remap(edge.from),
      to = remap(edge.to);
    const holds = (nodeId: string, a?: CurveAnchor) =>
      !!a && !!out.connections.nodes[nodeId]?.anchors.some(b => key(b) === key(a));
    if (!from || !to || key(from) === key(to) || !holds(edge.fromNodeId, from) || !holds(edge.toNodeId, to))
      delete out.connections.edges[id];
    else Object.assign(edge, { from, to });
  }
  for (const path of Object.values(out.paths))
    path.width.stations = path.width.stations.flatMap(st => {
      const anchor = remap(st.anchor, false);
      return anchor ? [{ ...st, anchor }] : [];
    });
  // A bridge stands whole inside the map or not at all.
  for (const [id, bridge] of Object.entries(out.connections.bridges)) {
    const river = remap(bridge.riverAnchor, false),
      from = remap(bridge.from, false),
      to = remap(bridge.to, false);
    if (!river || !from || !to) delete out.connections.bridges[id];
    else Object.assign(bridge, { riverAnchor: river, from, to });
  }
  for (const [id, p] of Object.entries(out.placements)) if (!p.site.outer.every(inside)) delete out.placements[id];
  // A feature's access lies on a path that may have lost its first segments' parts.
  for (const f of Object.values(out.environment?.features ?? {}) as { access?: CurveAnchor }[])
    if (f.access) f.access = remap(f.access, false) ?? f.access;
  if (out.site) {
    const site = out.site;
    // The site's copies of its fixed paths are the cropped paths themselves.
    site.fixedPaths = site.fixedPaths.flatMap(p => (out.paths[p.id] ? [structuredClone(out.paths[p.id])] : []));
    out.site.domain = regionBoolean(out.site.domain, [square], "intersection");
    if (out.site.edge) out.site.edge = regionBoolean(out.site.edge, [square], "intersection");
    out.site.water = out.site.water
      .map(w => ({ ...w, polygons: regionBoolean(w.polygons, [square], "intersection") }))
      .filter(w => w.polygons.length)
      .map(w => (w.riverPathId && !out.paths[w.riverPathId] ? { id: w.id, polygons: w.polygons } : w));
    out.site.crossings = out.site.crossings.filter(
      c => [c.approachA, c.approachB].every(inside) && out.connections.bridges[c.bridgeId]
    );
    if (out.site.descriptor) out.site.descriptor.frame.extentMeters = extentMeters;
  }
  return out;
}

// --- Comparing what lies inside the smaller map. ---

interface Tally {
  total: number;
  same: number;
  changed: number;
  missing: number;
  added: number;
  /** Cut by the smaller map's edge: its part inside lies on the larger map's same object. */
  continued: number;
  /** Cut by the edge, and its part inside moved. */
  edgeChanged: number;
  /** Only on the larger map, and not whole inside the smaller one: the smaller map's edge cut it away (plan §10.3,
   * decision 7). */
  framed: number;
  examples: string[];
}
type Kinds = Record<string, Record<string, Tally>>;

const category = (id: string) =>
  id
    .replace(/^district:[0-9a-f]+(:cell:[0-9a-f]+)?$/, m => (m.includes(":cell:") ? "cell" : "district"))
    .replace(/x+$/, "")
    .replace(/:\d+$/, "")
    .replace(/-\d+$/, "");

function tally(kinds: Kinds, kind: string, id: string): Tally {
  kinds[kind] ??= {};
  const k = kinds[kind],
    cat = category(id);
  k[cat] ??= {
    total: 0,
    same: 0,
    changed: 0,
    missing: 0,
    added: 0,
    continued: 0,
    edgeChanged: 0,
    framed: 0,
    examples: []
  };
  return k[cat];
}
const note = (t: Tally, id: string) => {
  if (t.examples.length < 6) t.examples.push(id);
};
const r6 = (v: unknown): unknown =>
  typeof v === "number"
    ? Math.round(v * 1e6) / 1e6
    : Array.isArray(v)
      ? v.map(r6)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r6(x)]))
        : v;
const same = (a: unknown, b: unknown) => JSON.stringify(r6(a)) === JSON.stringify(r6(b));

/**
 * Every item: its points (to tell inside from edge) and its content (to tell same from changed). With `within` (the
 * smaller map), a street block's joins to road junctions beyond it are left out: the smaller map's edge cut them.
 */
function items(doc: VectorCityDocument, within?: (p: Point) => boolean) {
  const list: { kind: string; id: string; points: Point[]; content: unknown; line?: Point[] }[] = [];
  const anchorAt = (a: CurveAnchor | undefined): Point[] => {
    const path = a && doc.paths[a.pathId];
    if (!path) return [];
    try {
      return [evaluateAnchor(path, a)];
    } catch {
      return [];
    }
  };
  const joins = <T extends { nodeId: string }>(mouths: T[]) =>
    within
      ? mouths.filter(m => {
          const node = doc.connections.nodes[m.nodeId];
          return !!node && within(node.position);
        })
      : mouths;
  // A district's street blocks wholly beyond the smaller map were cut away with it.
  const onMap = (cellId: string) => {
    const c = doc.fabric?.cells[cellId];
    return !within || (!!c && unpackPoints(c.ring, c.origin as Point).some(within));
  };
  const fabricContent = <T extends { hash: string; mouths: { nodeId: string }[]; cellIds?: string[] }>(record: T) => {
    const { hash: _hash, ...rest } = record;
    return {
      ...rest,
      mouths: joins(record.mouths),
      ...(record.cellIds ? { cellIds: record.cellIds.filter(onMap) } : {})
    };
  };
  for (const p of Object.values(doc.paths)) {
    const line = samplePath(p).map(q => q.point);
    list.push({ kind: "paths", id: p.id, points: line, content: { role: p.role, line, width: p.width }, line });
  }
  for (const p of Object.values(doc.placements))
    list.push({
      kind: "placements",
      id: p.id,
      // Its ways in are its own: one beyond the map leaves it out as its land beyond does.
      points: [...p.site.outer, ...p.accesses.flatMap(anchorAt)],
      content: { m: p.modelId, p: p.position, f: p.facingDegrees, mi: p.mirrored, s: p.site }
    });
  for (const c of Object.values(doc.fabric?.cells ?? {})) {
    const ring = unpackPoints(c.ring, c.origin as Point);
    list.push({ kind: "cells", id: c.id, points: ring.length ? ring : [c.origin as Point], content: fabricContent(c) });
  }
  for (const d of Object.values(doc.fabric?.districts ?? {}))
    list.push({
      kind: "districts",
      id: d.id,
      points: unpackPoints(d.outline, d.origin as Point),
      content: fabricContent(d)
    });
  const env = doc.environment;
  // A feature's anchors on a path the map's edge cut are compared by the points they give, not by their parameters.
  const anchorPoint = (a: unknown) => {
    const c = a as CurveAnchor | undefined,
      path = c && doc.paths[c.pathId];
    return path ? { pathId: c.pathId, point: evaluateAnchor(path, c) } : a;
  };
  for (const [id, f] of Object.entries(env?.features ?? {})) {
    const { access, waterAnchor, ...rest } = f as { access?: unknown; waterAnchor?: unknown };
    const g = f as { boundary?: VectorPolygon; entrance?: Point; access?: CurveAnchor };
    list.push({
      kind: "features",
      id,
      points: [...(g.boundary?.outer ?? []), ...(g.entrance ? [g.entrance] : []), ...anchorAt(g.access)],
      content: { ...rest, access: anchorPoint(access), waterAnchor: anchorPoint(waterAnchor) }
    });
  }
  for (const w of env?.watermills ?? [])
    list.push({ kind: "watermills", id: w.id, points: w.millhousePolygon as Point[], content: w });
  for (const [id, m] of Object.entries(env?.monasteries ?? {}))
    list.push({ kind: "monasteries", id, points: (m as { precinct: Point[] }).precinct, content: m });
  for (const [group, value] of Object.entries(env?.landmarks ?? {}))
    for (const l of (value ?? []) as { id: string; center: Point }[])
      list.push({ kind: "landmarks", id: `${group}:${l.id}`, points: [l.center], content: l });
  for (const r of Object.values(doc.regions))
    list.push({ kind: "regions", id: r.id, points: r.outer, content: { k: r.kind, o: r.outer, h: r.holes } });
  return list;
}

function compare(small: VectorCityDocument, large: VectorCityDocument): Kinds {
  const h = small.frame.extentMeters / 2 - 1,
    inside = (p: Point) => Math.abs(p[0]) <= h && Math.abs(p[1]) <= h,
    kinds: Kinds = {},
    a = items(small, inside),
    b = new Map(items(large, inside).map(x => [`${x.kind}|${x.id}`, x]));
  const seen = new Set<string>();
  for (const x of a) {
    const t = tally(kinds, x.kind, x.id),
      y = b.get(`${x.kind}|${x.id}`);
    seen.add(`${x.kind}|${x.id}`);
    t.total++;
    const edge = x.points.length > 0 && !x.points.every(inside);
    if (!y) {
      t.missing++;
      note(t, x.id);
    } else if (!edge) {
      if (same(x.content, y.content)) t.same++;
      else {
        t.changed++;
        note(t, x.id);
      }
    } else if (x.line && y.line) {
      const lineL = y.line;
      if (x.line.filter(inside).every(p => nearestOnPolyline(p, lineL).dist < 0.05)) t.continued++;
      else {
        t.edgeChanged++;
        note(t, x.id);
      }
    } else if (same(x.content, y.content)) t.same++;
    else {
      t.edgeChanged++;
      note(t, x.id);
    }
  }
  for (const [key, y] of b)
    if (!seen.has(key) && y.points.some(inside)) {
      const t = tally(kinds, y.kind, y.id);
      if (y.points.every(inside)) {
        t.added++;
        note(t, `+${y.id}`);
      } else t.framed++;
    }
  return kinds;
}

/** Area of the town's land inside the smaller map that only one of the two has. */
function domainDifference(small: VectorCityDocument, large: VectorCityDocument) {
  const h = small.frame.extentMeters / 2,
    square: VectorPolygon = {
      outer: [
        [-h, -h],
        [h, -h],
        [h, h],
        [-h, h]
      ],
      holes: []
    },
    a = regionBoolean(small.site?.domain ?? [], [square], "intersection"),
    b = regionBoolean(large.site?.domain ?? [], [square], "intersection"),
    area = (r: VectorPolygon[]) => r.reduce((n, p) => n + regionArea(p), 0);
  return Math.round(area(regionBoolean(a, b, "difference")) + area(regionBoolean(b, a, "difference")));
}

/** Per timed span of the urban pass: how many items inside the smaller map differ, and in what. */
function phaseDifferences(small: Map<string, VectorCityDocument>, large: Map<string, VectorCityDocument>) {
  const out: { phase: string; differing: number; domainM2: number; kinds?: Record<string, string[]> }[] = [];
  for (const [phase, a] of small) {
    const b = large.get(phase);
    if (!b) continue;
    const kinds = compare(a, b),
      bad: Record<string, string[]> = {};
    let differing = 0;
    for (const [kind, cats] of Object.entries(kinds))
      for (const [cat, t] of Object.entries(cats)) {
        const n = t.changed + t.missing + t.edgeChanged + t.added;
        if (!n) continue;
        differing += n;
        bad[kind] ??= [];
        bad[kind].push(`${cat} ${n}: ${t.examples.slice(0, 3).join(" ")}`);
      }
    out.push({ phase, differing, domainM2: domainDifference(a, b), ...(differing ? { kinds: bad } : {}) });
  }
  return out;
}

function summary(doc: VectorCityDocument) {
  const r = doc.urban?.report;
  return {
    extentMeters: Math.round(doc.frame.extentMeters),
    paths: Object.keys(doc.paths).length,
    placements: Object.keys(doc.placements).length,
    cells: Object.keys(doc.fabric?.cells ?? {}).length,
    assignedDwellings: r?.assignedDwellings,
    unplacedDwellings: r?.unplacedDwellings,
    unplacedFacilities: r?.unplacedFacilities.map(f => `${f.id}:${f.reason}`)
  };
}

/** Only the categories that are not all the same, for the record. */
function differences(kinds: Kinds) {
  const out: Record<string, Record<string, Partial<Tally>>> = {};
  for (const [kind, cats] of Object.entries(kinds))
    for (const [cat, t] of Object.entries(cats)) {
      out[kind] ??= {};
      out[kind][cat] =
        t.changed || t.missing || t.added || t.edgeChanged
          ? t
          : { same: t.same, continued: t.continued, total: t.total };
    }
  return out;
}

it.runIf(!!output)(
  "W1: what changes inside the map when only the map grows",
  async () => {
    const rows: Record<string, unknown>[] = [];
    for (const name of CASES) {
      const started = performance.now();
      const row: Record<string, unknown> = { case: name, scale: SCALE };
      try {
        const standalone = STANDALONE.find(c => c.name === name);
        let large: { source: VectorCityDocument; task: Task };
        if (standalone) {
          // A: the whole generation, both maps as the code lays them.
          const small = standaloneRequest(standalone, 1);
          large = standaloneRequest(standalone, SCALE);
          const s = generate(small.source, small.task, "A small"),
            l = generate(large.source, large.task, "A large");
          row.A = {
            small: summary(s.urban),
            large: summary(l.urban),
            sameTask: same(small.task, large.task),
            input: differences(compare(small.source, large.source)),
            skeleton: differences(compare(s.skeleton, l.skeleton)),
            urban: differences(compare(s.urban, l.urban))
          };
        } else large = await fmgRequest(name);
        // B (W1 only): one input on the larger map, cropped to the smaller. A town now generated on its generation
        // range and cut to its map (W2) is cut by the generator itself, so B is asked for with CE_FRAME_W1_B.
        if (!process.env.CE_FRAME_W1_B) {
          row.seconds = Math.round((performance.now() - started) / 100) / 10;
          rows.push(row);
          console.log(JSON.stringify({ case: name, seconds: row.seconds }));
          writeFileSync(output!, `${JSON.stringify(rows, null, 1)}\n`);
          continue;
        }
        const extent = large.source.frame.extentMeters / SCALE,
          cropped = cropInput(large.source, extent),
          snapS = new Map<string, VectorCityDocument>(),
          snapL = new Map<string, VectorCityDocument>(),
          s = generate(cropped, large.task, "B small", snapS),
          l = generate(large.source, large.task, "B large", snapL);
        row.B = {
          small: summary(s.urban),
          large: summary(l.urban),
          plans: compareRequests(
            await urbanRequests(s.skeleton, large.task),
            await urbanRequests(l.skeleton, large.task)
          ),
          phases: phaseDifferences(snapS, snapL),
          input: differences(compare(cropped, large.source)),
          skeleton: differences(compare(s.skeleton, l.skeleton)),
          urban: differences(compare(s.urban, l.urban))
        };
      } catch (e) {
        row.error = String((e as Error).stack ?? e).slice(0, 600);
      }
      row.seconds = Math.round((performance.now() - started) / 100) / 10;
      rows.push(row);
      console.log(JSON.stringify({ case: name, seconds: row.seconds, error: row.error }));
      writeFileSync(output!, `${JSON.stringify(rows, null, 1)}\n`);
    }
  },
  3_600_000
);

/**
 * Plan §10 (W2): the cost of generating on the generation range. Each standalone town at `frameScale` 1 and at
 * CE_FRAME_W2_SCALE (default 2: a walled town's map of five radii widened to the default limit of ten), timed, with
 * how much of the larger town lies beyond the smaller map.
 * CE_FRAME_W2_OUT=<json> npx vitest run <this file>
 */
const timingOutput = process.env.CE_FRAME_W2_OUT;
it.runIf(!!timingOutput)(
  "W2: generation time on the generation range",
  () => {
    const scale = Number(process.env.CE_FRAME_W2_SCALE ?? 2),
      rows: Record<string, unknown>[] = [];
    for (const c of STANDALONE.filter(c => CASES.includes(c.name))) {
      const row: Record<string, unknown> = { case: c.name, scale };
      try {
        const timed = (frameScale: number) => {
          const started = performance.now(),
            request = standaloneRequest(c, frameScale),
            input = performance.now(),
            made = generate(request.source, request.task, `x${frameScale}`),
            done = performance.now();
          return {
            made,
            seconds: {
              input: Math.round(input - started) / 1000,
              city: Math.round(done - input) / 1000
            }
          };
        };
        const small = timed(1),
          large = timed(scale),
          h = small.made.urban.frame.extentMeters / 2,
          outside = (points: Point[]) => points.some(p => Math.abs(p[0]) > h || Math.abs(p[1]) > h),
          beyond = items(large.made.urban).filter(x => x.points.length && outside(x.points));
        const byKind: Record<string, number> = {};
        for (const x of beyond) byKind[x.kind] = (byKind[x.kind] ?? 0) + 1;
        Object.assign(row, {
          extentMeters: [small.made.urban.frame.extentMeters, large.made.urban.frame.extentMeters].map(Math.round),
          seconds: [small.seconds, large.seconds],
          bytes: [JSON.stringify(small.made.urban).length, JSON.stringify(large.made.urban).length],
          beyondSmallMap: byKind,
          tanneriesBeyond: beyond.filter(x => x.id.includes("workshop:tanning")).length
        });
      } catch (e) {
        row.error = String((e as Error).message ?? e).slice(0, 300);
      }
      rows.push(row);
      console.log(JSON.stringify(row));
      writeFileSync(timingOutput!, `${JSON.stringify(rows, null, 1)}\n`);
    }
  },
  3_600_000
);

/**
 * Plan §10 (W2): a town generated on its generation range and cut to its map is the same town on every map. Each
 * standalone town at `frameScale` 1 and at each of CE_FRAME_W2_CHECK_SCALES (default 1.25, 1.5 and 2), compared
 * inside the smaller map: every item there must be the same, or continue past its edge on the larger map.
 * CE_FRAME_W2_CHECK_OUT=<json> npx vitest run <this file>
 */
const checkOutput = process.env.CE_FRAME_W2_CHECK_OUT;
it.runIf(!!checkOutput)(
  "W2: the same town on every map",
  async () => {
    const scales = (process.env.CE_FRAME_W2_CHECK_SCALES ?? "1.25,1.5,2").split(",").map(Number),
      rows: Record<string, unknown>[] = [];
    for (const name of CASES) {
      const c = STANDALONE.find(c => c.name === name),
        row: Record<string, unknown> = { case: name };
      try {
        const make = async (frameScale: number) => {
            const request = c ? standaloneRequest(c, frameScale) : await fmgRequest(name, frameScale);
            return { request, made: generate(request.source, request.task, `x${frameScale}`) };
          },
          base = await make(1);
        row.small = { ...summary(base.made.urban), outside: outsideMap(base.made.urban) };
        row.scales = [];
        for (const scale of scales) {
          const other = await make(scale),
            kinds = compare(base.made.urban, other.made.urban),
            bad: Record<string, string[]> = {};
          let differing = 0,
            framed = 0;
          for (const [kind, cats] of Object.entries(kinds))
            for (const [cat, t] of Object.entries(cats)) {
              framed += t.framed;
              const n = t.changed + t.missing + t.edgeChanged + t.added;
              if (!n) continue;
              differing += n;
              bad[kind] ??= [];
              bad[kind].push(`${cat} ${n}: ${t.examples.slice(0, 3).join(" ")}`);
            }
          (row.scales as unknown[]).push({
            scale,
            sameTask: same(base.request.task, other.request.task),
            large: { ...summary(other.made.urban), outside: outsideMap(other.made.urban) },
            differing,
            framed,
            ...(differing ? { kinds: bad } : {})
          });
        }
      } catch (e) {
        row.error = String((e as Error).stack ?? e).slice(0, 600);
      }
      rows.push(row);
      console.log(JSON.stringify(row));
      writeFileSync(checkOutput!, `${JSON.stringify(rows, null, 1)}\n`);
    }
  },
  3_600_000
);

/** The people housed beyond the map, as the report gives them. */
function outsideMap(doc: VectorCityDocument) {
  const r = doc.urban?.report;
  return { dwellings: r?.outsideMapDwellings ?? 0, population: r?.outsideMapPopulation ?? 0 };
}
