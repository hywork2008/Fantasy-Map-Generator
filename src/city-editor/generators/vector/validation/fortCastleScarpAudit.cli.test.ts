/**
 * K0 of the castle scarp (docs/plan/ce-meshless-fort-castle-scarp.md §9, §11): how far the ground outside a fort's
 * curtain stays level before it falls, and how the way up rises and falls, on standalone forts. Later stages run the
 * same audit; the scarp's and the neck ditches' cut is measured against the ground without them.
 *
 *   CE_FORT_SCARP_OUT=docs/analytics/ce-meshless-fort-castle-scarp-k0-20261218.json \
 *     npx vitest run src/city-editor/generators/vector/validation/fortCastleScarpAudit.cli.test.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castle";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortReliefClass, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { checkFortApproach, fortApproachGeometry } from "./fortApproach";

const OUT = process.env.CE_FORT_SCARP_OUT;
const SEEDS = Number(process.env.CE_FORT_SCARP_SEEDS ?? 2);
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

type Route = "plain" | "river" | "coast";

const LANDFORMS: { fortTerrain: FortTerrainSetting; route: Route }[] = [
  { fortTerrain: "spur-fort", route: "plain" },
  { fortTerrain: "summit-crag", route: "plain" },
  { fortTerrain: "ridge-crest", route: "plain" },
  { fortTerrain: "crag-and-tail", route: "plain" },
  { fortTerrain: "mesa", route: "plain" },
  { fortTerrain: "pinnacle", route: "plain" },
  { fortTerrain: "escarpment-edge", route: "plain" },
  { fortTerrain: "cuesta-crest", route: "plain" },
  { fortTerrain: "river-bend", route: "river" },
  { fortTerrain: "coastal-headland", route: "coast" }
];
const CLASSES: FortReliefClass[] = ["hill", "upland", "mountain"];

/** The curtain is read this finely, and the ground outside it at these distances (§2.1). */
const CURTAIN_STEP_METERS = 4;
const OFFSETS_METERS = [10, 20, 40];
/** The ground counts as fallen when it is this far below the wall's footing 10 m out (§4). */
const FALLEN_METERS = 3;
/** The ground outside stands above the wall's footing when it is this much higher 10 m out. */
const HIGHER_METERS = 0.5;
/** A cliff: the first 2 m outward steeper than this (35°). */
const CLIFF_GRADE = 0.7;
const CLIFF_SEARCH_METERS = 200;
/** The way out of the gate is left as it is (§7.6): curtain points this near the gate are not counted. */
const GATE_CLEAR_METERS = 12;
/** The way up is read this finely; rises and falls smaller than this are noise. */
const ROUTE_STEP_METERS = 2;
const ROUTE_HYSTERESIS_METERS = 1;
/** Earthworks the scarp stages add (§7.3, §7.7): measured as cut against the ground without them. */
const SCARP_IDS = [`${CASTLE_FEATURE_ID}:scarp`, `${CASTLE_FEATURE_ID}:neck-ditch`];

function generate(seed: string, fortTerrain: FortTerrainSetting, fortRelief: FortReliefClass, route: Route) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(250),
    historicalPeriod: "highMedieval",
    fortTerrain,
    fortRelief,
    elevationRelief: 1,
    forestSettings: { version: 1, mode: "surroundings", density: "standard" }
  };
  const water =
    route === "river" ? { rivers: ["meander"] } : route === "coast" ? { coast: "bay", rivers: [] } : { rivers: [] };
  settings.config = withPortTargets({
    ...settings.config,
    ...(water as Partial<GenerationSettings["config"]>),
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1, frameScale: 1 };
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed,
      targetPopulation: 250,
      mode: "medieval-facilities",
      frameScale: 1
    },
    () => {
      throw new Error("editor input expected");
    }
  );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

const isScarpWork = (id: string) => SCARP_IDS.some(prefix => id === prefix || id.startsWith(`${prefix}:`));

/** The document without the scarp's earthworks: the ground they were cut from. */
function withoutScarp(doc: VectorCityDocument): VectorCityDocument {
  const relief = doc.environment!.relief!;
  return {
    ...doc,
    environment: {
      ...doc.environment!,
      relief: { ...relief, earthworks: relief.earthworks.filter(w => !isScarpWork(w.id)) }
    }
  };
}

/** Points along a polyline every `step` metres (its vertices' straight runs). */
function densify(line: readonly Point[], step: number, closed: boolean): { point: Point; normal: Point }[] {
  const out: { point: Point; normal: Point }[] = [],
    n = closed ? line.length : line.length - 1;
  for (let i = 0; i < n; i++) {
    const a = line[i],
      b = line[(i + 1) % line.length],
      len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const k = Math.max(1, Math.round(len / step)),
      normal: Point = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
    for (let j = 0; j < k; j++) {
      const t = (closed ? j + 0.5 : j) / k;
      out.push({ point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], normal });
    }
  }
  if (!closed && line.length) out.push({ point: line.at(-1)!, normal: [0, 0] });
  return out;
}

const quantile = (values: number[], q: number, digits = 1) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return +sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))].toFixed(digits);
};
const share = (values: boolean[]) =>
  values.length ? +(values.filter(Boolean).length / values.length).toFixed(3) : null;

/** The ground outside the curtain (§9: `flatBermShare`, `dropAt*`, `scarpDistance`). */
function curtainMetrics(doc: VectorCityDocument, ring: Point[], gate: Point | undefined) {
  const terrain = vectorTerrain(doc),
    h = terrain.heightAt,
    drops: number[][] = OFFSETS_METERS.map(() => []),
    cliffs: number[] = [],
    fallen: boolean[] = [],
    higher: boolean[] = [];
  // The ground the scarp leaves as it is (the way up and the gate approach, §7.6) is not counted where it lies.
  const scarp = doc.environment?.relief?.earthworks.find(w => w.kind === "scarp"),
    openings = scarp?.kind === "scarp" ? (scarp.openings ?? []) : [],
    nearOpening = (q: Point) =>
      openings.some(
        o => pointInPolygon(q, o) || densify(o, 2, true).some(s => Math.hypot(s.point[0] - q[0], s.point[1] - q[1]) < 8)
      );
  let water = 0,
    opened = 0,
    foldedBack = 0;
  for (const { point: p, normal } of densify(ring, CURTAIN_STEP_METERS, true)) {
    if (gate && Math.hypot(p[0] - gate[0], p[1] - gate[1]) < GATE_CLEAR_METERS) continue;
    let [nx, ny] = normal;
    if (pointInPolygon([p[0] + nx, p[1] + ny], ring)) [nx, ny] = [-nx, -ny];
    const out = (d: number): Point => [p[0] + nx * d, p[1] + ny * d],
      footing = h([p[0] - nx * 2, p[1] - ny * 2]);
    if (terrain.waterAt(out(10)) !== null) {
      water++;
      continue;
    }
    // A re-entrant curtain: 10 m out lies inside the castle again, its ground a floor, not what lies outside.
    if (pointInPolygon(out(10), ring)) {
      foldedBack++;
      continue;
    }
    if (openings.length && nearOpening(out(10))) {
      opened++;
      continue;
    }
    OFFSETS_METERS.forEach((d, i) => {
      drops[i].push(footing - h(out(d)));
    });
    fallen.push(footing - h(out(10)) >= FALLEN_METERS);
    higher.push(h(out(10)) - footing >= HIGHER_METERS);
    // The cliff, or the water's edge, whichever comes first (water guards the wall's foot as a cliff does).
    let cliff = CLIFF_SEARCH_METERS;
    for (let d = 1; d <= CLIFF_SEARCH_METERS; d++) {
      if (terrain.waterAt(out(d)) !== null || (h(out(d)) - h(out(d + 2))) / 2 > CLIFF_GRADE) {
        cliff = d;
        break;
      }
    }
    cliffs.push(cliff);
  }
  return {
    samples: cliffs.length,
    overWater: water,
    opened,
    foldedBack,
    flatBermShare: share(fallen.map(f => !f)),
    higherOutsideShare: share(higher),
    dropAt10: quantile(drops[0], 0.5),
    dropAt20: quantile(drops[1], 0.5),
    dropAt40: quantile(drops[2], 0.5),
    scarpDistance: quantile(cliffs, 0.5),
    scarpDistanceP90: quantile(cliffs, 0.9),
    cliffBeyond20Share: share(cliffs.map(d => d > 20)),
    cliffBeyond40Share: share(cliffs.map(d => d > 40))
  };
}

/** How the way up rises and falls from the gate to its foot (§13): the roller coaster the next design addresses. */
function routeMetrics(doc: VectorCityDocument, gateFirst: Point[], ring: Point[]) {
  const h = vectorTerrain(doc).heightAt,
    all = densify(gateFirst, ROUTE_STEP_METERS, false).map(s => s.point),
    // The way is read from where it leaves the curtain: its stretch inside the castle is the court's floor.
    leave = Math.max(
      0,
      all.findIndex(p => !pointInPolygon(p, ring))
    ),
    points = all.slice(leave),
    z = points.map(h),
    length = (points.length - 1) * ROUTE_STEP_METERS;
  let travel = 0,
    climbsDown = 0,
    reversals = 0,
    direction = 0,
    anchor = z[0],
    gate60 = 0,
    max10 = 0;
  for (let i = 1; i < z.length; i++) {
    travel += Math.abs(z[i] - z[i - 1]);
    // Walking down from the gate, any stretch that climbs again is against the way's fall.
    if (z[i] > z[i - 1]) climbsDown += z[i] - z[i - 1];
    if (Math.abs(z[i] - anchor) >= ROUTE_HYSTERESIS_METERS) {
      const sign = Math.sign(z[i] - anchor);
      if (direction && sign !== direction) reversals++;
      direction = sign;
      anchor = z[i];
    }
    if (i * ROUTE_STEP_METERS <= 60) gate60 = Math.max(gate60, Math.abs(z[i] - z[i - 1]) / ROUTE_STEP_METERS);
    const back = i - 10 / ROUTE_STEP_METERS;
    if (back >= 0) max10 = Math.max(max10, Math.abs(z[i] - z[back]) / 10);
  }
  const net = z[0] - z.at(-1)!;
  return {
    lengthMeters: length,
    netDropMeters: +net.toFixed(1),
    travelMeters: +travel.toFixed(1),
    travelToNet: +(travel / Math.max(1, Math.abs(net))).toFixed(2),
    climbAgainstMeters: +climbsDown.toFixed(1),
    reversals,
    maxGrade10m: +max10.toFixed(2),
    gate60Grade: +gate60.toFixed(2)
  };
}

/** The scarp's cut against the ground without it, over the castle's surroundings (§9 `cutVolume`, `innerChange`). */
function cutMetrics(doc: VectorCityDocument, ring: Point[]) {
  const relief = doc.environment?.relief;
  if (!relief?.earthworks.some(w => isScarpWork(w.id)))
    return { cutVolumeM3: 0, maxCutMeters: 0, innerChangeMeters: 0, scarpWorks: 0 };
  const now = vectorTerrain(doc).heightAt,
    before = vectorTerrain(withoutScarp(doc)).heightAt,
    xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    step = 4,
    reach = 160;
  let volume = 0,
    deepest = 0,
    inner = 0;
  for (let x = Math.min(...xs) - reach; x <= Math.max(...xs) + reach; x += step)
    for (let y = Math.min(...ys) - reach; y <= Math.max(...ys) + reach; y += step) {
      const p: Point = [x, y],
        cut = before(p) - now(p);
      if (pointInPolygon(p, ring)) inner = Math.max(inner, Math.abs(cut));
      else if (cut > 0) {
        volume += cut * step * step;
        deepest = Math.max(deepest, cut);
      }
    }
  return {
    cutVolumeM3: Math.round(volume),
    maxCutMeters: +deepest.toFixed(1),
    innerChangeMeters: +inner.toFixed(2),
    scarpWorks: relief.earthworks.filter(w => isScarpWork(w.id)).length
  };
}

it.skipIf(!OUT)(
  "audits the ground outside standalone forts' curtains (castle scarp K0)",
  () => {
    const rows: Record<string, unknown>[] = [];
    for (const { fortTerrain, route } of LANDFORMS)
      for (const fortRelief of CLASSES)
        for (let s = 0; s < SEEDS; s++) {
          const seed = `scarp-${fortTerrain}-${fortRelief}-${s}`,
            row: Record<string, unknown> = { seed, fortTerrain, fortRelief, route };
          rows.push(row);
          const started = performance.now();
          let doc: VectorCityDocument;
          try {
            doc = generate(seed, fortTerrain, fortRelief, route);
          } catch (error) {
            row.error = String(error);
            continue;
          }
          row.generationMs = Math.round(performance.now() - started);
          const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`],
            approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
          if (!curtain) {
            row.noCurtain = true;
            continue;
          }
          const ring = samplePath(curtain).map(sample => sample.point);
          if (ring.length > 2 && Math.hypot(ring[0][0] - ring.at(-1)![0], ring[0][1] - ring.at(-1)![1]) < 1e-6)
            ring.pop();
          let way = approach ? samplePath(approach).map(sample => sample.point) : undefined;
          if (way && pointInPolygon(way.at(-1)!, ring)) way = way.reverse();
          const gate = way?.[0];
          const earthworks = doc.environment?.relief?.earthworks ?? [];
          Object.assign(row, {
            curtainMeters: Math.round(densify(ring, 1, true).length),
            tiers: earthworks.filter(w => w.id.startsWith(`${CASTLE_FEATURE_ID}:tier:`)).length,
            outposts: earthworks.filter(w => w.id.startsWith(`${CASTLE_FEATURE_ID}:outpost:`)).length,
            neckDitches: earthworks.filter(w => w.id.startsWith(`${CASTLE_FEATURE_ID}:neck-ditch:`)).length,
            approachViolations: (() => {
              const geometry = fortApproachGeometry(doc);
              return geometry ? checkFortApproach(geometry).length : 0;
            })(),
            wallWaterViolations: detectWallWaterViolations(doc, 2.0).length,
            ...curtainMetrics(doc, ring, gate),
            ...cutMetrics(doc, ring),
            ...(way ? { wayUp: routeMetrics(doc, way, ring) } : {})
          });
        }

    const groups = new Map<string, Record<string, unknown>[]>();
    for (const row of rows) {
      if (row.flatBermShare === undefined) continue;
      const key = ["mesa", "pinnacle", "river-bend", "coastal-headland"].includes(row.fortTerrain as string)
        ? (row.fortTerrain as string)
        : `others-${row.fortRelief}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    const median = (list: Record<string, unknown>[], pick: (r: Record<string, unknown>) => unknown) =>
      quantile(
        list.map(pick).filter((v): v is number => typeof v === "number"),
        0.5,
        2
      );
    const summary = [...groups].map(([group, list]) => ({
      group,
      forts: list.length,
      flatBermShare: median(list, r => r.flatBermShare),
      higherOutsideShare: median(list, r => r.higherOutsideShare),
      dropAt10: median(list, r => r.dropAt10),
      dropAt20: median(list, r => r.dropAt20),
      dropAt40: median(list, r => r.dropAt40),
      scarpDistance: median(list, r => r.scarpDistance),
      cliffBeyond20Share: median(list, r => r.cliffBeyond20Share),
      cliffBeyond40Share: median(list, r => r.cliffBeyond40Share),
      routeTravelToNet: median(list, r => (r.wayUp as { travelToNet?: number } | undefined)?.travelToNet),
      routeClimbAgainst: median(
        list,
        r => (r.wayUp as { climbAgainstMeters?: number } | undefined)?.climbAgainstMeters
      ),
      routeReversals: median(list, r => (r.wayUp as { reversals?: number } | undefined)?.reversals),
      routeMaxGrade10m: median(list, r => (r.wayUp as { maxGrade10m?: number } | undefined)?.maxGrade10m),
      gate60Grade: median(list, r => (r.wayUp as { gate60Grade?: number } | undefined)?.gate60Grade),
      generationMs: median(list, r => r.generationMs)
    }));

    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(
      OUT!,
      `${JSON.stringify({ design: "docs/plan/ce-meshless-fort-castle-scarp.md", seeds: SEEDS, summary, rows }, null, 1)}\n`
    );
  },
  3_600_000
);
