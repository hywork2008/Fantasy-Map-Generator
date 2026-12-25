/**
 * K0 of the castle scarp (docs/plan/ce-meshless-fort-castle-scarp.md §9, §11): how far the ground outside a fort's
 * curtain stays level before it falls, and how the way up rises and falls, on standalone forts. Later stages run the
 * same audit; the scarp's and the neck ditches' cut is measured against the ground without them.
 *
 *   CE_FORT_SCARP_OUT=docs/analytics/ce-meshless-fort-castle-scarp-k0-20261218.json \
 *     npx vitest run src/city-editor/generators/vector/validation/fortCastleScarpAudit.cli.test.ts
 *
 * The curtain's measures live in `fortCurtainMetrics.ts`, shared with the real castles' references (R4).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { restyleVectorCastle } from "@/city-editor/generators/vector/generation/castleWorks";
import {
  matchesVectorUrbanFingerprint,
  vectorUrbanFingerprint
} from "@/city-editor/generators/vector/generation/urbanState";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { SCARP_TOE_EASE_METERS } from "@/city-editor/generators/vector/terrain/scarp";
import type { FortReliefClass, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { checkFortApproach, fortApproachGeometry } from "./fortApproach";
import {
  type FortAuditRoute,
  fortAuditRoute,
  fortCurtainRing,
  fortWayUp,
  generateAuditFort,
  wayUpMetrics
} from "./fortAuditSample";
import { CURTAIN_STEP_METERS, curtainMetrics, densify, quantile } from "./fortCurtainMetrics";

const OUT = process.env.CE_FORT_SCARP_OUT;
/** A folder to write each generated fort's document to (`<seed>.json`), to open them in CE (K4). */
const DOCS = process.env.CE_FORT_SCARP_DOCS;
const SEEDS = Number(process.env.CE_FORT_SCARP_SEEDS ?? 2);

const DEFAULT_LANDFORMS: { fortTerrain: FortTerrainSetting; route: FortAuditRoute }[] = [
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
/**
 * `CE_FORT_SCARP_LANDFORMS` (comma-separated archetypes) measures other landforms than the default ten, as the real
 * castles' comparison does (docs/plan/ce-meshless-real-castle-references.md §7): a river bend gets a river, a
 * headland a coast.
 */
const LANDFORMS = process.env.CE_FORT_SCARP_LANDFORMS
  ? process.env.CE_FORT_SCARP_LANDFORMS.split(",").map(name => {
      const fortTerrain = name.trim() as FortTerrainSetting;
      return { fortTerrain, route: fortAuditRoute(fortTerrain) };
    })
  : DEFAULT_LANDFORMS;
const CLASSES: FortReliefClass[] = ["hill", "upland", "mountain"];

/** Earthworks the scarp stages add (§7.3, §7.7): measured as cut against the ground without them. */
const SCARP_IDS = [`${CASTLE_FEATURE_ID}:scarp`, `${CASTLE_FEATURE_ID}:neck-ditch`];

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

/**
 * Where along the curtain the scarp falls as a face (its toe found), stops as a ditch (the ground runs on, §7.7 as
 * K3 laid it) or is left open (§7.6), and where the ground 20 m out stands above the ground 10 m out (K6-0, §18).
 */
function scarpPointMetrics(doc: VectorCityDocument, ring: Point[]) {
  const scarp = doc.environment?.relief?.earthworks.find(w => w.kind === "scarp");
  if (scarp?.kind !== "scarp") return {};
  const h = vectorTerrain(doc).heightAt,
    ditchToe =
      scarp.bermMeters + scarp.faceMeters / Math.tan((scarp.faceDegrees * Math.PI) / 180) + 1.5 + SCARP_TOE_EASE_METERS,
    openings = scarp.openings ?? [];
  const counts = { face: 0, ditch: 0, opened: 0 },
    inverted = { face: 0, ditch: 0, opened: 0 };
  for (const { point: p, normal } of densify(ring, CURTAIN_STEP_METERS, true)) {
    let [nx, ny] = normal;
    if (pointInPolygon([p[0] + nx, p[1] + ny], ring)) [nx, ny] = [-nx, -ny];
    let best = 0;
    scarp.ring.forEach((q, i) => {
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(scarp.ring[best][0] - p[0], scarp.ring[best][1] - p[1]))
        best = i;
    });
    const out10: Point = [p[0] + nx * 10, p[1] + ny * 10],
      kind = openings.some(o => pointInPolygon(out10, o))
        ? "opened"
        : Math.abs(scarp.toeMeters[best] - ditchToe) < 0.2
          ? "ditch"
          : "face";
    counts[kind]++;
    if (h([p[0] + nx * 20, p[1] + ny * 20]) > h(out10) + 0.5) inverted[kind]++;
  }
  const total = counts.face + counts.ditch + counts.opened || 1,
    rate = (k: keyof typeof counts) => (counts[k] ? +(inverted[k] / counts[k]).toFixed(3) : null);
  return {
    scarpPoints: {
      faceShare: +(counts.face / total).toFixed(3),
      ditchShare: +(counts.ditch / total).toFixed(3),
      openedShare: +(counts.opened / total).toFixed(3),
      invertedInFace: rate("face"),
      invertedInDitch: rate("ditch"),
      invertedInOpened: rate("opened")
    }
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

/** Everything the audit reads off one fort's document (§9, §18). */
function measureFort(doc: VectorCityDocument): Record<string, unknown> {
  const ring = fortCurtainRing(doc);
  if (!ring) return { noCurtain: true };
  const way = fortWayUp(doc, ring),
    gate = way?.[0];
  const earthworks = doc.environment?.relief?.earthworks ?? [];
  return {
    curtainMeters: Math.round(densify(ring, 1, true).length),
    tiers: earthworks.filter(w => w.id.startsWith(`${CASTLE_FEATURE_ID}:tier:`)).length,
    outposts: earthworks.filter(w => w.id.startsWith(`${CASTLE_FEATURE_ID}:outpost:`)).length,
    neckDitches: earthworks.filter(w => w.id.startsWith(`${CASTLE_FEATURE_ID}:neck-ditch:`)).length,
    approachViolations: (() => {
      const geometry = fortApproachGeometry(doc);
      return geometry ? checkFortApproach(geometry).length : 0;
    })(),
    wallWaterViolations: detectWallWaterViolations(doc, 2.0).length,
    ...curtainMetrics(doc, ring, gate ? [gate] : []),
    ...cutMetrics(doc, ring),
    ...scarpPointMetrics(doc, ring),
    ...(way ? { wayUp: wayUpMetrics(vectorTerrain(doc).heightAt, way, ring) } : {})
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
            doc = generateAuditFort(seed, fortTerrain, fortRelief, route);
          } catch (error) {
            row.error = String(error);
            continue;
          }
          row.generationMs = Math.round(performance.now() - started);
          if (DOCS) {
            mkdirSync(DOCS, { recursive: true });
            writeFileSync(join(DOCS, `${seed}.json`), JSON.stringify(doc));
          }
          Object.assign(row, measureFort(doc));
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

/**
 * Saved maps (K5, §11): each document in `CE_FORT_SCARP_SAVED` (a fort saved before the scarp, `<seed>.json`) is
 * measured as it was saved, read by today's code (its ground must not change), and after its castle is restyled
 * (the castle's works laid again, the scarp among them). Written to `CE_FORT_SCARP_OUT`.
 */
const SAVED = process.env.CE_FORT_SCARP_SAVED;
it.skipIf(!SAVED || !OUT)(
  "measures saved forts as saved and after their castle is restyled (castle scarp K5)",
  () => {
    const rows: Record<string, unknown>[] = [];
    for (const file of readdirSync(SAVED!)
      .filter(f => f.endsWith(".json"))
      .sort()) {
      const saved = JSON.parse(readFileSync(join(SAVED!, file), "utf8")) as VectorCityDocument,
        // As the castle style control does: the town it adopted stays adopted after the castle is restyled.
        owned = !!saved.urban && matchesVectorUrbanFingerprint(saved, saved.urban.adoptedFingerprint),
        restyled = restyleVectorCastle(structuredClone(saved), "auto");
      if (restyled && owned && restyled.urban) restyled.urban.adoptedFingerprint = vectorUrbanFingerprint(restyled);
      if (restyled && DOCS) {
        mkdirSync(DOCS, { recursive: true });
        writeFileSync(join(DOCS, file.replace(/\.json$/, ".restyled.json")), JSON.stringify(restyled));
      }
      rows.push({
        seed: file.replace(/\.json$/, ""),
        savedErrors: validateVectorDocument(saved).length,
        saved: measureFort(saved),
        restyled: restyled ? { errors: validateVectorDocument(restyled).length, ...measureFort(restyled) } : null
      });
    }
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(OUT!, `${JSON.stringify({ design: "docs/plan/ce-meshless-fort-castle-scarp.md", rows }, null, 1)}\n`);
  },
  600_000
);
