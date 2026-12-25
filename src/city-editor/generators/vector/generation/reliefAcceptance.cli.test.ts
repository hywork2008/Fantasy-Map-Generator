import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { DEFAULT_SITE_CONFIG, withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { synthSite } from "@/city-editor/generators/site/synthSite";
import { cellHouseCount, cellHouseRing, fabricHouseId } from "@/city-editor/generators/vector/fabric/pack";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { reliefStreetMetrics } from "@/city-editor/renderers/vector/reliefStreetMetrics";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { vectorRoadRibbons } from "@/city-editor/renderers/vector/roadRibbons";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { vectorCastleProfile } from "./castleProfile";
import { vectorInputFromEditor } from "./editorInput";
import { vectorInputFromDescriptor } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

/**
 * Natural relief P8j (docs/plan/ce-meshless-natural-relief.md §1, §10): the acceptance cases, generated and measured.
 * CE_RELIEF_P8J_OUT=<json> npx vitest run <this file>; CE_RELIEF_P8J_CASES and CE_RELIEF_P8J_SEEDS narrow it.
 */

/** The standalone editor's frame (VectorEditorPage). */
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

type Period = "earlyMedieval" | "highMedieval" | "lateMedieval" | "ageOfExploration";
interface StandaloneCase {
  name: string;
  period: Period;
  population: number;
  citadel: boolean;
  /** preset:scale[:landform], or none for level ground. */
  relief?: string;
  rivers?: "through"[];
  seeds: string[];
}

/** §1: the motte (1), the castle on a hill (2), the town on a slope (3); every case checks the ground (4). */
const STANDALONE: StandaloneCase[] = [
  // A motte on level ground: the period and the town's settings alone, no fort mode or template.
  { name: "motte", period: "earlyMedieval", population: 1000, citadel: true, seeds: ["c0-0", "c0-1", "c0-2", "c0-3"] },
  // A castle on the end of a ridge and on a slope over the town, up a road held to its grade.
  {
    name: "spur-castle",
    period: "highMedieval",
    population: 3000,
    citadel: true,
    relief: "flat:3:spur",
    seeds: ["c0-0", "c0-1", "c0-2", "c0-3"]
  },
  {
    name: "slope-castle",
    period: "highMedieval",
    population: 3000,
    citadel: true,
    relief: "slope:3",
    seeds: ["c0-0", "c0-1", "c0-2", "c0-3"]
  },
  // A town on a slope, a river through it.
  {
    name: "slope-town",
    period: "lateMedieval",
    population: 3000,
    citadel: false,
    relief: "slope:3",
    rivers: ["through"],
    seeds: ["c0-0", "c0-1", "c0-2", "c0-3"]
  },
  // §10's fixed case: the standalone defaults on a dome (temp/1118-ce-workhome/ce-vector-20261126-115331.json).
  {
    name: "dome",
    period: "ageOfExploration",
    population: 5000,
    citadel: false,
    relief: "dome:1",
    rivers: ["through"],
    seeds: ["h2zpmt"]
  }
];

function standalone(c: StandaloneCase, seed: string): VectorCityDocument {
  const [preset, scale, landform] = (c.relief ?? "").split(":");
  const settings = {
    ...defaultGenerationSettings(),
    population: defaultPopulationSettings(c.population),
    historicalPeriod: c.period,
    ...(c.relief
      ? {
          elevationPreset: preset as "dome",
          elevationRelief: Number(scale),
          ...(landform ? { terrainField: { template: landform as "spur" } } : {})
        }
      : {})
  };
  settings.config = withPortTargets({
    ...settings.config,
    rivers: c.rivers ?? [],
    features: { ...settings.config.features, citadel: c.citadel }
  });
  const input = vectorInputFromEditor({ settings, seed, frame: FRAME, lotOccupancy: 1 });
  input.context.targetPopulation = c.population;
  const wall = vectorWallChoice(settings, seed, input.context.historicalPeriod, FRAME.extentMeters);
  const skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall });
  return generateVectorUrban(skeleton.document, { ...DEFAULT_VECTOR_URBAN, population: c.population, lotOccupancy: 1 });
}

/**
 * An FMG town in a mountain valley: a synthesized descriptor whose heights are a valley 120 m deep along the town's
 * river as the meshless town draws it, falling 20 m downstream across the frame, at FMG's lattice spacing.
 */
export function mountainValley(seed: string): VectorCityDocument {
  const d = synthSite("smallCity", { ...DEFAULT_SITE_CONFIG, coast: "none", rivers: ["through"], relief: true }, seed);
  const field = d.terrain.heightfield!,
    half = ((field.size - 1) * field.spacingMeters) / 2,
    // The river's course as the meshless town lays it from the descriptor.
    course = Object.values(vectorInputFromDescriptor(d).paths)
      .filter(p => p.role === "river")
      .flatMap(p => samplePath(p).map(q => q.point)),
    from = course[0],
    to = course.at(-1)!,
    flow = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const toCourse = (p: Point) => Math.min(...course.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])));
  field.elevationsMeters = field.elevationsMeters.map((_, i) => {
    const p: Point = [
        -half + (i % field.size) * field.spacingMeters,
        half - Math.floor(i / field.size) * field.spacingMeters
      ],
      down = ((p[0] - from[0]) * (to[0] - from[0]) + (p[1] - from[1]) * (to[1] - from[1])) / flow / (2 * half);
    return round(300 + 120 * (1 - Math.exp(-((toCourse(p) / 350) ** 2))) - 20 * down);
  });
  d.terrain.elevationMeters = 300;
  d.terrain.gradePercent = 25;
  d.rivers[0].flowElevation = { upstreamMeters: 310, downstreamMeters: 290 };
  const skeleton = generateVectorSkeleton(vectorInputFromDescriptor(d), { ...DEFAULT_VECTOR_GENERATION, seed });
  return generateVectorUrban(skeleton.document, {
    ...DEFAULT_VECTOR_URBAN,
    population: d.burg.population,
    lotOccupancy: 1
  });
}

/** §10's checks of a generated town on relief. */
function measure(doc: VectorCityDocument) {
  const terrain = vectorTerrain(doc),
    data = vectorRenderData(doc),
    ground = data.ground?.heightAt ?? terrain.heightAt,
    natural = doc.environment?.relief ? naturalHeightFunction(doc.environment.relief) : terrain.heightAt,
    roads = data.reliefRoads,
    hub = doc.site?.center ?? [0, 0],
    row: Record<string, unknown> = {
      unplacedPopulation: doc.urban?.report.unplacedPopulation,
      houses: doc.urban?.report.housingBuildings,
      relief: terrain.hasRelief,
      diagnostics: [...new Set((doc.generation?.diagnostics ?? []).map(d => d.code))]
    };
  const reach = Math.max(
    ...Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .flatMap(p => samplePath(p).map(s => Math.hypot(s.point[0] - hub[0], s.point[1] - hub[1]))),
    doc.site?.descriptor?.frame.cityRadiusMeters ?? FRAME.cityRadiusMeters
  );
  const rise = (() => {
    let low = Infinity,
      high = -Infinity;
    for (let a = 0; a < 32; a++)
      for (let r = 0; r <= reach; r += 20) {
        const h = natural([hub[0] + Math.cos((a * Math.PI) / 16) * r, hub[1] + Math.sin((a * Math.PI) / 16) * r]);
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    return round(high - low);
  })();
  row.reliefInTownMeters = rise;
  // Streets (§10, P8e): steps, stone faces, cross fall, steep carts and doors.
  if (roads) {
    const m = reliefStreetMetrics({
      ribbons: vectorRoadRibbons(doc).ribbons,
      surfaceAt: p => roads.streets.surfaceAt(p),
      faces: roads.faces,
      entrances: roads.entrances
    });
    row.streets = {
      steps: m.surfaceSteps.count,
      stepMax: round(m.surfaceSteps.maxMeters, 2),
      stepAt: m.surfaceSteps.at.slice(0, 6).map(p => [round(p[0], 0), round(p[1], 0)]),
      faceArea: round(
        Object.values(m.faces).reduce((n, f) => n + f.areaSquareMeters, 0),
        0
      ),
      faceMax: round(Math.max(0, ...Object.values(m.faces).map(f => f.maxHeightMeters))),
      faces: Object.fromEntries(Object.entries(m.faces).map(([k, f]) => [k, round(f.areaSquareMeters, 0)])),
      crossFall: m.crossFall.map(n => round(n, 0)),
      steepHighwayMeters: round(m.steepCart.highwayMeters, 0),
      steepTownMeters: round(m.steepCart.townMeters, 0),
      entrancesOff: m.entrances.off,
      entrances: m.entrances.count,
      entranceMax: round(m.entrances.maxMeters, 2),
      stairs: roads.stairs.length
    };
  }
  // Buildings (§5.1): the downhill plinth and the uphill sinking against their limits.
  const floors = new Map((roads?.entrances ?? []).map(e => [e.id, e.floor]));
  const rings: [string, Point[]][] = [];
  for (const cell of Object.values(doc.fabric?.cells ?? {}))
    for (let i = 0; i < cellHouseCount(cell); i++) rings.push([fabricHouseId(cell.id, i), cellHouseRing(cell, i)]);
  for (const s of data.surfaces)
    if (s.kind === "building" && floors.has(s.id) && s.polygons[0]) rings.push([s.id, s.polygons[0].outer]);
  const worst: [string, number, number][] = [];
  let exposed = 0,
    undercroft = 0,
    sunk = 0,
    exposureMax = 0,
    sinkMax = 0,
    stepped = 0;
  for (const [id, ring] of rings) {
    const floor = floors.get(id);
    if (floor === undefined) continue;
    const { low, high } = terrain.groundRange(ring);
    exposureMax = Math.max(exposureMax, floor - low);
    sinkMax = Math.max(sinkMax, high - floor);
    if (floor - low > 0.3) stepped++;
    if (floor - low > 1.2) undercroft++;
    if (floor - low > 3.5) {
      exposed++;
      worst.push([id, round(floor - low), round(high - low)]);
    }
    if (high - floor > 2.5) sunk++;
  }
  row.buildings = {
    measured: rings.length,
    plinthOver03: stepped,
    undercroft,
    exposedOver35: exposed,
    sunkOver25: sunk,
    exposureMax: round(exposureMax),
    exposedAt: worst.slice(0, 6),
    sinkMax: round(sinkMax)
  };
  // Roads over the natural cliffs: a road's ground, every metre along it and across its width, where the natural
  // ground rises over 1 in 1 within a metre (a cliff, not a slope a road may climb).
  const bridges = Object.values(doc.connections.bridges).map(b => b.roadPathId);
  let cliff = 0;
  const cliffAt: [string, number, number][] = [];
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "road" || bridges.includes(path.id)) continue;
    const line = samplePath(path).map(q => q.point),
      half = (path.width.leftMeters + path.width.rightMeters) / 2;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-6) continue;
      const ux = (b[0] - a[0]) / length,
        uy = (b[1] - a[1]) / length;
      for (let t = 0; t < length; t += 1)
        for (const o of [-half, 0, half]) {
          const p: Point = [a[0] + ux * t - uy * o, a[1] + uy * t + ux * o],
            steep = [0, 1, 2, 3].some(k => {
              const angle = (k * Math.PI) / 4,
                d: Point = [Math.cos(angle) * 0.5, Math.sin(angle) * 0.5];
              return Math.abs(natural([p[0] + d[0], p[1] + d[1]]) - natural([p[0] - d[0], p[1] - d[1]])) > 1;
            });
          if (steep && terrain.waterAt(p) === null) {
            cliff++;
            if (cliffAt.length < 6) cliffAt.push([path.id, round(p[0], 0), round(p[1], 0)]);
          }
        }
    }
  }
  row.roadsOverCliffs = { count: cliff, at: cliffAt };
  // Rivers: the water never rises downstream (one way along the river, either way).
  row.rivers = Object.values(doc.paths)
    .filter(p => p.role === "river")
    .map(p => {
      let up = 0,
        down = 0,
        prev: number | null = null;
      for (const s of samplePath(p)) {
        const level = terrain.waterAt(s.point);
        if (level === null) continue;
        if (prev !== null && level > prev + 0.01) up++;
        if (prev !== null && level < prev - 0.01) down++;
        prev = level;
      }
      return { rises: Math.min(up, down) };
    });
  // §1.4: no step in the ground that the natural ground does not have, away from what levels it on purpose (streets,
  // plinths and terraces, quays, the castle's works, water). A 2 m lattice over the town.
  const castle = doc.environment?.features[CASTLE_FEATURE_ID];
  const earthworks = doc.environment?.relief?.earthworks ?? [],
    levelled = [
      ...(data.prisms ?? []).map(p => p.ring),
      ...terrain.quays.map(q => q.polygon.outer),
      ...(castle ? [castle.boundary.outer] : [])
    ],
    nearLine = (p: Point, line: Point[], reachMeters: number) =>
      line.some((a, i) => {
        const b = line[i + 1];
        if (!b) return false;
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) < reachMeters;
      }),
    onEarthwork = (p: Point) =>
      earthworks.some(w =>
        w.kind === "mound"
          ? Math.hypot(p[0] - w.center[0], p[1] - w.center[1]) < w.baseRadiusMeters + 2
          : nearLine(p, w.closed ? [...w.line, w.line[0]] : w.line, w.widthMeters / 2 + 2)
      ),
    on = (p: Point) =>
      !!roads?.streets.surfaceAt(p) ||
      terrain.waterAt(p) !== null ||
      onEarthwork(p) ||
      levelled.some(r => pointInPolygon(p, r));
  const walls = Object.values(doc.paths)
    .filter(p => p.role === "wall")
    .map(p => pathSurface(p).outer);
  let steps = 0,
    stepMax = 0;
  const stepAt: [string, number, number][] = [],
    near: Record<string, number> = {},
    riverLines = Object.values(doc.paths)
      .filter(p => p.role === "river")
      .map(p => samplePath(p).map(q => q.point)),
    /** What a step lies beside: a road's edge, a river's bank, a town wall, or none of them. */
    nearOf = (p: Point) =>
      [0, 1, 2, 3, 4, 5, 6, 7].some(k => roads?.streets.surfaceAt([p[0] + Math.cos(k) * 3, p[1] + Math.sin(k) * 3]))
        ? "road"
        : riverLines.some(line => nearLine(p, line, 40))
          ? "river"
          : walls.some(w => nearLine(p, [...w, w[0]], 6))
            ? "wall"
            : "other";
  for (let y = hub[1] - reach; y <= hub[1] + reach; y += 2)
    for (let x = hub[0] - reach; x <= hub[0] + reach; x += 2) {
      const p: Point = [x, y],
        q: Point = [x + 2, y],
        r: Point = [x, y + 2];
      if (Math.hypot(x - hub[0], y - hub[1]) > reach || on(p) || walls.some(w => pointInPolygon(p, w))) continue;
      for (const n of [q, r]) {
        if (on(n) || walls.some(w => pointInPolygon(n, w))) continue;
        const made = Math.abs(ground(n) - ground(p)) - Math.abs(natural(n) - natural(p));
        if (made > 0.5) {
          steps++;
          stepMax = Math.max(stepMax, made);
          const kind = nearOf(p);
          near[kind] = (near[kind] ?? 0) + 1;
          if (stepAt.filter(a => a[0] === kind).length < 4) stepAt.push([kind, round(p[0], 0), round(p[1], 0)]);
        }
      }
    }
  row.groundSteps = { count: steps, maxMeters: round(stepMax, 2), near, at: stepAt };
  // The castle (§1.1, §1.2).
  if (castle) {
    const centre = polygonCentroid(castle.boundary.outer),
      settings = doc.generation!.settings,
      approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
    row.castle = {
      style: vectorCastleProfile(doc, settings, settings.castle?.placement === "detached").profile.style,
      detached: settings.castle?.placement === "detached",
      riseOverTown: round(natural(centre) - natural(hub)),
      earthworks: (doc.environment?.relief?.earthworks ?? [])
        .filter(w => w.ownerId === CASTLE_FEATURE_ID)
        .map(w => w.id.slice(CASTLE_FEATURE_ID.length + 1)),
      approachMeters: approach ? round(samplePath(approach).at(-1)!.distance, 0) : null
    };
  }
  return row;
}

const output = process.env.CE_RELIEF_P8J_OUT;
const only = process.env.CE_RELIEF_P8J_CASES?.split(",");
const seeds = process.env.CE_RELIEF_P8J_SEEDS?.split(",");
it.runIf(!!output)(
  "P8j: natural relief acceptance",
  () => {
    const rows: Record<string, unknown>[] = [];
    const run = (name: string, seed: string, make: () => VectorCityDocument) => {
      const row: Record<string, unknown> = { case: name, seed },
        started = performance.now();
      try {
        Object.assign(row, measure(make()));
      } catch (error) {
        row.error = String(error instanceof Error ? error.message : error).slice(0, 200);
      }
      row.ms = Math.round(performance.now() - started);
      rows.push(row);
      console.log(JSON.stringify(row));
    };
    for (const c of STANDALONE)
      if (!only || only.includes(c.name))
        for (const seed of seeds ?? c.seeds) run(c.name, seed, () => standalone(c, seed));
    if (!only || only.includes("fmg-valley"))
      for (const seed of seeds ?? ["v0", "v1", "v2", "v3"]) run("fmg-valley", seed, () => mountainValley(seed));
    writeFileSync(output!, `${JSON.stringify(rows, null, 1)}\n`);
  },
  3_600_000
);
