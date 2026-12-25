/**
 * N0 of the forts' natural terrain (docs/plan/ce-meshless-natural-fort-terrain.md §9, §10): real castles, generated
 * forts and terrain mode measured alike (`naturalTerrainMetrics.ts`), and the forts held against the design's
 * criteria. Later stages run the same audit; it reports what falls short and fails on nothing.
 *
 *   CE_NATURAL_FORT_OUT=docs/analytics/ce-meshless-natural-fort-terrain-n0-20261222.json \
 *     npx vitest run src/city-editor/generators/vector/validation/naturalFortTerrainAudit.cli.test.ts
 *
 * `CE_NATURAL_FORT_SEEDS` (default 1; the stages' gates take 4) sets the seeds per landform and relief class. The
 * first seed is the one the design's baseline was measured with.
 *
 * A run of four seeds is made faster in parts, run side by side and then joined into one record:
 *   CE_NATURAL_FORT_LANDFORMS=mesa,pinnacle  only these landforms
 *   CE_NATURAL_FORT_JOIN=a.json,b.json       takes the forts from these records instead of generating them
 *
 *   CE_NATURAL_FORT_DOCS=temp/forts          keeps each document, to open it in CE
 * Forts generated side by side take longer each: `generationMs` is only good from a run on its own.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { it } from "vitest";
import index from "@/city-editor/data/references/castles/index.json";
import { polygonArea } from "@/city-editor/generators/geom";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { vectorCastleAssembly } from "@/city-editor/generators/vector/generation/castleKitAssembly";
import { vectorFortFacilityLayout } from "@/city-editor/generators/vector/generation/castlePlan";
import { generateVectorTerrain } from "@/city-editor/generators/vector/generation/terrainGeneration";
import { bridgeGeometry } from "@/city-editor/generators/vector/geometry/network";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import {
  type FortReliefClass,
  type FortTerrainSetting,
  TERRAIN_ARCHETYPES
} from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { fortAuditRoute, fortCurtainRing, fortWayUp, generateAuditFort, wayUpMetrics } from "./fortAuditSample";
import { curtainMetrics, densify } from "./fortCurtainMetrics";
import {
  type CastleSite,
  castleSite,
  GROUND_RADIUS_METERS,
  type GroundForm,
  groundForm,
  median,
  ROAD_STEP_METERS,
  type RoadGrades,
  ringCenter,
  riverClimb,
  roadGrades,
  WAY_GRADES
} from "./naturalTerrainMetrics";

const OUT = process.env.CE_NATURAL_FORT_OUT;
const SEEDS = Number(process.env.CE_NATURAL_FORT_SEEDS ?? 1);
const REFERENCES = join(import.meta.dirname, "../../../data/references/castles");

/** A folder to write each generated fort's document to (`<seed>.json`), to open them in CE. */
const DOCS = process.env.CE_NATURAL_FORT_DOCS;
const JOIN = process.env.CE_NATURAL_FORT_JOIN?.split(",");

const ALL_LANDFORMS: FortTerrainSetting[] = [
  "spur-fort",
  "summit-crag",
  "ridge-crest",
  "mountain-pass",
  "river-bend",
  "escarpment-edge",
  "coastal-headland",
  "lowland-moated",
  "crag-and-tail",
  "cuesta-crest",
  "mesa",
  "pinnacle"
];
const LANDFORMS = process.env.CE_NATURAL_FORT_LANDFORMS
  ? ALL_LANDFORMS.filter(name => process.env.CE_NATURAL_FORT_LANDFORMS!.split(",").includes(name))
  : ALL_LANDFORMS;
const CLASSES: FortReliefClass[] = ["hill", "upland", "mountain"];
/** Landforms that are one hill by nature (§4.2), and those that are flat by nature: left out where §9 says so. */
const LONE_HILLS: FortTerrainSetting[] = ["summit-crag", "pinnacle", "mesa"];
const FLAT_LANDFORMS: FortTerrainSetting[] = ["lowland-moated"];
/** References that stand on flat land, or are palaces: no pattern for a fort on a hill. */
const FLAT_REFERENCES = ["bourtange", "bodiam", "chambord", "chenonceau", "versailles", "alcazar-seville"];
/** The curtain compared with a generated fort's, where a reference has several outermost ones. */
const MAIN_CURTAIN: Record<string, string> = {
  gaillard: "wall:outer-bailey",
  conwy: "wall:castle",
  bojnice: "wall:castle"
};
/** The last stretch below a mountain castle's gate may be steeper (§6.1). */
const MOUNTAIN_LAST_METERS = 200;

/** The earthworks' earth is summed this finely, this far round the castle. */
const EARTH_STEP_METERS = 4;
const EARTH_REACH_METERS = 200;

type RoadClass = "approach" | "fmg-road" | "auto-road" | "input-road" | "other";
const roadClass = (id: string): RoadClass =>
  id === `${CASTLE_FEATURE_ID}:approach`
    ? "approach"
    : ((["fmg-road", "auto-road", "input-road"] as const).find(prefix => id.startsWith(prefix)) ?? "other");

interface ReferenceRow {
  castle: string;
  archetype: string;
  onHill: boolean;
  radiusMeters: number;
  form: GroundForm;
  site: CastleSite | null;
}

interface FortRow {
  seed: string;
  fortTerrain: FortTerrainSetting;
  fortRelief: FortReliefClass;
  generationMs: number;
  form: GroundForm;
  site: CastleSite | null;
  /** The same place on the ground without its earthworks. */
  bareSite: CastleSite | null;
  reliefParts: string[];
  earthworks: Record<string, number>;
  /** Earth cut and filled by the earthworks, per square metre inside the curtain (§5.2, 5). */
  earthPerM2: number;
  /** The ground outside the curtain (castle scarp §18.4). */
  outside: ReturnType<typeof curtainMetrics>;
  facilities: { placed: number; left: number };
  diagnostics: string[];
  roads: ({ id: string; class: RoadClass } & RoadGrades)[];
  wayUp: ReturnType<typeof wayUpMetrics> | null;
  /** The approach's length above 15%, a mountain castle's last 200 m left out. */
  approachOver15Share: number | null;
  /** The furthest the 3D road stands off the ground the audits read, along the approach. */
  drawnRoadGapMeters: number | null;
  riverClimbMeters: number;
  rivers: number;
  /** The sea its route asks for (a coast) is on the document. */
  hasSea: boolean;
  documentBytes: number;
  wallWaterViolations: number;
  bridges: number;
  dryBridges: number;
  lowBridges: number;
  kitSpans: number;
  bridgeViolations: string[];
}

/** The corners a reference's wall was traced with. */
function wallCorners(doc: VectorCityDocument, id: string): Point[] {
  const { source } = doc.paths[id];
  if (source.kind !== "curve") throw new Error(`traced wall expected: ${id}`);
  return source.segments.map(segment => segment.from);
}

function measureReferences(): ReferenceRow[] {
  const rows: ReferenceRow[] = [];
  for (const castle of index.castles) {
    if (!("baked" in castle)) continue;
    const doc = JSON.parse(readFileSync(join(REFERENCES, `${castle.id}.json`), "utf8")) as VectorCityDocument,
      heightAt = vectorTerrain(doc).heightAt,
      offset = ("frameOffsetMeters" in castle ? castle.frameOffsetMeters : undefined) ?? [0, 0],
      center: Point = [-offset[0], -offset[1]],
      // The frame's edge bounds what can be read around a castle that stands off its centre.
      room = (p: Point) => castle.frameMeters / 2 - Math.max(Math.abs(p[0]), Math.abs(p[1])),
      radiusMeters = Math.min(GROUND_RADIUS_METERS, room(center)),
      circuits = Object.values(doc.connections.circuits),
      wall = MAIN_CURTAIN[castle.id] ?? circuits.find(circuit => !circuit.parentCircuitId)?.pathId,
      ring = wall === undefined ? undefined : wallCorners(doc, wall);
    rows.push({
      castle: castle.id,
      archetype: castle.archetype,
      onHill: !FLAT_REFERENCES.includes(castle.id),
      radiusMeters,
      form: groundForm(heightAt, center, radiusMeters),
      site: ring
        ? castleSite(heightAt, ring, Math.min(GROUND_RADIUS_METERS, Math.floor(room(ringCenter(ring)) / 10) * 10))
        : null
    });
  }
  return rows;
}

/** The most any of the document's rivers climbs. */
function climbingRiver(doc: VectorCityDocument): number {
  const heightAt = vectorTerrain(doc).heightAt,
    downstream = doc.environment?.relief?.channelMode === "follow-heightmap";
  return Math.max(
    0,
    ...Object.values(doc.paths)
      .filter(path => path.role === "river")
      .map(path =>
        riverClimb(
          heightAt,
          samplePath(path).map(sample => sample.point),
          downstream
        )
      )
  );
}

function measureFort(doc: VectorCityDocument, fortRelief: FortReliefClass) {
  const ring = fortCurtainRing(doc);
  if (!ring) throw new Error("fort without a curtain");
  // The site is measured about the mean of the curtain's samples, its closing one counted, as the baseline was.
  const siteRing = [...ring, ring[0]],
    terrain = vectorTerrain(doc),
    heightAt = terrain.heightAt,
    // A road that holds its height is read there, its bridges' decks included (§6.3).
    roadLevel = (p: Point) => terrain.roadLevelAt(p) ?? heightAt(p),
    relief = doc.environment!.relief!,
    bare = vectorTerrain({
      ...doc,
      environment: { ...doc.environment!, relief: { ...relief, earthworks: [] } }
    }).heightAt,
    earthworks: Record<string, number> = {},
    way = fortWayUp(doc, ring),
    water = vectorWaterSurfaces(doc),
    bridgeViolations: string[] = [];
  // The castle's works: a road's bed is its road's, counted with the roads.
  for (const work of relief.earthworks)
    if (!(work.kind === "road-grade" && work.pathId !== undefined))
      earthworks[work.kind] = (earthworks[work.kind] ?? 0) + 1;
  for (const bridge of Object.values(doc.connections.bridges)) {
    try {
      bridgeGeometry(doc, bridge, water);
    } catch (error) {
      bridgeViolations.push((error as Error).message);
    }
  }

  let approachOver15Share: number | null = null,
    drawnRoadGapMeters: number | null = null;
  if (way) {
    const steps = densify(way, ROAD_STEP_METERS, false).map(sample => sample.point),
      ruled = steps.slice(fortRelief === "mountain" ? MOUNTAIN_LAST_METERS / ROAD_STEP_METERS : 0),
      grades = roadGrades(roadLevel, ruled),
      streets = vectorRenderData(doc).reliefRoads?.streets;
    approachOver15Share = grades.lengthMeters ? grades.over15Meters / grades.lengthMeters : 0;
    if (streets)
      for (const p of steps) {
        const drawn = streets.roadAt(p);
        if (drawn !== null) drawnRoadGapMeters = Math.max(drawnRoadGapMeters ?? 0, Math.abs(drawn - roadLevel(p)));
      }
  }
  const paths = Object.values(doc.paths),
    layout = vectorFortFacilityLayout(doc);
  let moved = 0;
  for (let x = -EARTH_REACH_METERS; x <= EARTH_REACH_METERS; x += EARTH_STEP_METERS)
    for (let y = -EARTH_REACH_METERS; y <= EARTH_REACH_METERS; y += EARTH_STEP_METERS) {
      const p: Point = [ringCenter(ring)[0] + x, ringCenter(ring)[1] + y];
      moved += Math.abs(heightAt(p) - bare(p)) * EARTH_STEP_METERS ** 2;
    }
  return {
    earthPerM2: moved / Math.abs(polygonArea(ring)),
    outside: curtainMetrics(doc, ring, way ? [way[0]] : []),
    facilities: { placed: layout?.facilities.length ?? 0, left: layout?.unplacedOnTiers?.length ?? 0 },
    diagnostics: (doc.generation?.diagnostics ?? []).map(d => (d.reason ? `${d.code}:${d.reason}` : d.code)),
    form: groundForm(
      heightAt,
      ringCenter(doc.environment!.features![CASTLE_FEATURE_ID].boundary.outer),
      GROUND_RADIUS_METERS
    ),
    site: castleSite(heightAt, siteRing, GROUND_RADIUS_METERS),
    bareSite: castleSite(bare, siteRing, GROUND_RADIUS_METERS),
    reliefParts: relief.parts.map(part => part.kind),
    earthworks,
    roads: paths
      .filter(path => path.role === "road")
      .map(path => ({
        id: path.id,
        class: roadClass(path.id),
        ...roadGrades(
          roadLevel,
          samplePath(path).map(sample => sample.point)
        )
      })),
    wayUp: way ? wayUpMetrics(roadLevel, way, ring) : null,
    approachOver15Share,
    drawnRoadGapMeters,
    riverClimbMeters: climbingRiver(doc),
    rivers: paths.filter(path => path.role === "river").length,
    hasSea: (doc.site?.water ?? []).some(water => !water.riverPathId),
    documentBytes: JSON.stringify(doc).length,
    wallWaterViolations: detectWallWaterViolations(doc, 2.0).length,
    bridges: Object.keys(doc.connections.bridges).length,
    dryBridges: terrain.dryBridges.length,
    lowBridges: terrain.dryBridges.filter(b => !b.clear).length,
    // A bridge over the gate's ditch the castle's parts still draw: it could not be laid as a dry one.
    kitSpans: (vectorCastleAssembly(doc)?.gateWorks.bridges ?? []).filter(b => b.kind !== "drawbridge").length,
    bridgeViolations
  };
}

interface FortRows {
  forts: FortRow[];
  failures: { seed: string; error: string }[];
}

function measureForts(): FortRows {
  const out: FortRows = { forts: [], failures: [] };
  for (const fortTerrain of LANDFORMS)
    for (const fortRelief of CLASSES)
      for (let s = 0; s < SEEDS; s++) {
        // The scarp audit's seeds, so that a fort can be looked up in both records.
        const seed = `scarp-${fortTerrain}-${fortRelief}-${s}`,
          started = performance.now();
        try {
          const doc = generateAuditFort(seed, fortTerrain, fortRelief, fortAuditRoute(fortTerrain)),
            generationMs = Math.round(performance.now() - started);
          if (DOCS) {
            mkdirSync(DOCS, { recursive: true });
            writeFileSync(join(DOCS, `${seed}.json`), JSON.stringify(doc));
          }
          out.forts.push({
            seed,
            fortTerrain,
            fortRelief,
            generationMs,
            ...measureFort(doc, fortRelief)
          });
        } catch (error) {
          out.failures.push({ seed, error: String(error) });
        }
      }
  return out;
}

function joinForts(files: readonly string[]): FortRows {
  const parts = files.map(file => JSON.parse(readFileSync(file, "utf8")) as FortRows);
  return { forts: parts.flatMap(part => part.forts), failures: parts.flatMap(part => part.failures) };
}

const FORM_KEYS = [
  "reliefMeters",
  "ringShare",
  "flatShare",
  "steepShare",
  "lag20",
  "lag80",
  "lag320",
  "radial"
] as const;
const formMedians = (rows: readonly { form: GroundForm }[]) => ({
  count: rows.length,
  ...Object.fromEntries(FORM_KEYS.map(key => [key, median(rows.map(row => row.form[key]))]))
});

const SITE_KEYS = ["rank", "aboveMeters", "guardedShare", "innerReliefMeters"] as const;
function siteMedians(sites: readonly (CastleSite | null)[]) {
  const read = sites.filter(site => site !== null);
  return {
    count: read.length,
    ...Object.fromEntries(SITE_KEYS.map(key => [key, median(read.map(site => site[key]))])),
    ways: WAY_GRADES.map((grade, i) => ({
      grade,
      reached: read.filter(site => site.detours[i] !== null).length,
      detour: median(read.map(site => site.detours[i]))
    }))
  };
}

function roadSummary(rows: readonly FortRow[]) {
  const roads = rows.flatMap(row => row.roads);
  return (["approach", "fmg-road", "auto-road", "input-road", "other"] as const).flatMap(name => {
    const list = roads.filter(road => road.class === name),
      length = list.reduce((sum, road) => sum + road.lengthMeters, 0);
    if (!length) return [];
    return [
      {
        class: name,
        count: list.length,
        lengthMeters: length,
        over10Share: list.reduce((sum, road) => sum + road.over10Meters, 0) / length,
        over15Share: list.reduce((sum, road) => sum + road.over15Meters, 0) / length,
        maxGrade: median(list.map(road => road.maxGrade))
      }
    ];
  });
}

/** The forts against §9's criteria. */
function criteria({ forts, failures }: FortRows, references: readonly ReferenceRow[]) {
  const without = (landforms: FortTerrainSetting[]) => forts.filter(row => !landforms.includes(row.fortTerrain)),
    hills = references.filter(row => row.onHill),
    most = (values: (number | null)[]) => Math.max(0, ...values.map(value => value ?? 0)),
    out: { stage: string; measure: string; value: number | null; target: [number, number]; met: boolean }[] = [],
    hold = (stage: string, measure: string, value: number | null, from: number, to: number) =>
      out.push({ stage, measure, value, target: [from, to], met: value !== null && value >= from && value <= to });
  hold("N1", "radial", median(without(LONE_HILLS).map(row => row.form.radial)), 0, 0.25);
  hold("N1", "ringShare", median(forts.map(row => row.form.ringShare)), 0.9, 99);
  hold("N1", "flatShare", median(without(FLAT_LANDFORMS).map(row => row.form.flatShare)), 0.1, 0.35);
  for (const key of ["lag20", "lag80", "lag320"] as const) {
    const real = median(hills.map(row => row.form[key]))!;
    hold("N1", key, median(forts.map(row => row.form[key])), real * 0.6, real * 1.6);
  }
  // A bed may stand off its smoothed level by the sampling's few centimetres, as terrain mode's own audit allows.
  hold("N1", "fortsWithClimbingRiver", forts.filter(row => row.riverClimbMeters > 0.05).length, 0, 0);
  {
    hold(
      "N2",
      "innerReliefMeters",
      median(without(FLAT_LANDFORMS).flatMap(row => (row.site ? [row.site.innerReliefMeters] : []))),
      15,
      999
    );
    const cart = WAY_GRADES.indexOf(0.15);
    hold(
      "N2",
      "fortsReachedAt15PercentShare",
      forts.filter(row => typeof row.bareSite?.detours[cart] === "number").length / forts.length,
      1,
      1
    );
    hold(
      "N2",
      "earthworks",
      median(forts.map(row => Object.values(row.earthworks).reduce((sum, count) => sum + count, 0))),
      0,
      4
    );
    // The ground outside the curtain, by the scarp design's §18.4: the share of forts that keep each measure. The
    // berm's share is measured and asked of none: natural slopes are kept (§13.4, §14.4, decided 2026-12-23).
    const kept = (rows: FortRow[], test: (outside: FortRow["outside"]) => boolean) =>
      rows.filter(row => test(row.outside)).length / rows.length;
    hold(
      "N2",
      "cliffWithin15KeptShare",
      kept(forts, o => (o.scarpDistance ?? 0) <= 15),
      0.9,
      1
    );
    hold(
      "N2",
      "cliffBeyond20KeptShare",
      kept(forts, o => (o.cliffBeyond20Share ?? 0) <= 0.45),
      0.9,
      1
    );
    hold(
      "N2",
      "higherOutsideKeptShare",
      kept(forts, o => (o.higherOutsideShare ?? 0) <= 0.1),
      0.9,
      1
    );
    hold("N2", "earthPerM2", most(forts.map(row => row.earthPerM2)), 0, 2);
    hold("N3", "approachOver15Share", most(forts.map(row => row.approachOver15Share)), 0, 0);
    hold(
      "N3",
      "highwayMaxGrade",
      most(forts.flatMap(row => row.roads.filter(r => r.class !== "approach").map(r => r.maxGrade))),
      0,
      0.1
    );
    hold("N3", "climbAgainstMeters", most(forts.map(row => row.wayUp?.climbAgainstMeters ?? null)), 0, 3);
    hold("N3", "drawnRoadGapMeters", most(forts.map(row => row.drawnRoadGapMeters)), 0, 0.1);
    hold("N4", "gateSpansNotBridges", most(forts.map(row => row.kitSpans)), 0, 0);
    hold("N4", "lowDryBridges", most(forts.map(row => row.lowBridges)), 0, 0);
  }
  const dry = forts.filter(row => {
    const route = fortAuditRoute(row.fortTerrain);
    return (route === "coast" && !row.hasSea) || (route === "river" && !row.rivers);
  });
  hold("all", "fortsWithoutTheirWater", dry.length, 0, 0);
  hold("all", "generationFailures", failures.length, 0, 0);
  hold("all", "generationMs", median(forts.map(row => row.generationMs)), 0, 800);
  hold(
    "all",
    "wallWaterViolations",
    forts.reduce((sum, row) => sum + row.wallWaterViolations, 0),
    0,
    0
  );
  hold(
    "all",
    "bridgeViolations",
    forts.reduce((sum, row) => sum + row.bridgeViolations.length, 0),
    0,
    0
  );
  return out;
}

/** Heights to the centimetre and shares to a tenth of a percent: finer digits only swell the record. */
const rounded = (key: string, value: unknown) =>
  typeof value === "number" && !Number.isInteger(value) ? +value.toFixed(key.endsWith("Meters") ? 2 : 3) : value;

it.skipIf(!OUT)(
  "measures real castles, generated forts and terrain mode alike (natural fort terrain N0)",
  () => {
    const references = measureReferences();

    const { forts, failures } = JOIN ? joinForts(JOIN) : measureForts();

    const terrains = TERRAIN_ARCHETYPES.flatMap(archetype =>
      (["upland", "mountain"] as const).map(reliefClass => {
        const { document } = generateVectorTerrain(undefined, {
          seed: `nat-${archetype}`,
          extentMeters: 1200,
          terrainGeneration: { archetype, reliefClass }
        });
        return {
          archetype,
          reliefClass,
          form: groundForm(vectorTerrain(document).heightAt, [0, 0], GROUND_RADIUS_METERS)
        };
      })
    );

    const hills = references.filter(row => row.onHill),
      summary = {
        form: {
          references: formMedians(hills),
          forts: formMedians(forts),
          ...Object.fromEntries(
            CLASSES.map(relief => [`forts-${relief}`, formMedians(forts.filter(row => row.fortRelief === relief))])
          ),
          terrains: formMedians(terrains)
        },
        site: {
          references: siteMedians(hills.map(row => row.site)),
          forts: siteMedians(forts.map(row => row.site)),
          fortsWithoutEarthworks: siteMedians(forts.map(row => row.bareSite))
        },
        roads: roadSummary(forts)
      };
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(
      OUT!,
      `${JSON.stringify(
        {
          design: "docs/plan/ce-meshless-natural-fort-terrain.md",
          seeds: SEEDS,
          criteria: criteria({ forts, failures }, references),
          summary,
          failures,
          references,
          forts,
          terrains
        },
        rounded,
        1
      )}\n`
    );
  },
  3_600_000
);
