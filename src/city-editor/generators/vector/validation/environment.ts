import { isMarketPalette } from "@/buildings/medieval/marketAppearance";
import { parseFreeformCity } from "@/city-editor/generators/freeform/freeformCity";
import { validateVectorCommerce } from "@/city-editor/generators/vector/commerceWorks";
import { validateVectorDefenses } from "@/city-editor/generators/vector/defense";
import { validateVectorFerries } from "@/city-editor/generators/vector/ferry";
import { validateVectorForest } from "@/city-editor/generators/vector/forest";
import { castleOutpostProblems } from "@/city-editor/generators/vector/generation/castleOutposts";
import { castleTierProblems } from "@/city-editor/generators/vector/generation/castleTiers";
import { isTownMoatId, TOWN_MOAT_ID } from "@/city-editor/generators/vector/generation/townMoatIds";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import {
  containsRegion,
  regionBoolean,
  regionsExceed,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { ringInside } from "@/city-editor/generators/vector/geometry/routing";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorGuilds } from "@/city-editor/generators/vector/guild";
import { validateVectorHarbor } from "@/city-editor/generators/vector/harbor";
import { validateVectorInns } from "@/city-editor/generators/vector/inn";
import { validateVectorOpenLandmarks } from "@/city-editor/generators/vector/landmark";
import { validateVectorLandUse } from "@/city-editor/generators/vector/landUse";
import { validateVectorMonasteries } from "@/city-editor/generators/vector/monastery";
import { validateVectorPlacedLandmarks } from "@/city-editor/generators/vector/placedLandmarks";
import { SCARP_LIMITS } from "@/city-editor/generators/vector/terrain/scarp";
import { validateVectorWatermills } from "@/city-editor/generators/vector/watermill";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { VECTOR_FEATURE_KINDS } from "@/city-editor/types/vector/environment";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorEarthwork } from "@/city-editor/types/vector/relief";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import { validateVectorLandscape } from "./landscape";

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const point = (v: unknown) =>
  Array.isArray(v) && v.length === 2 && v.every(n => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e7);
const ring = (v: unknown) =>
  Array.isArray(v) && v.length >= 3 && v.length <= 512 && v.every(point) && simpleContour(v, true);
const polygon = (p: unknown): boolean =>
  record(p) &&
  Object.keys(p).every(k => ["outer", "holes"].includes(k)) &&
  ring(p.outer) &&
  Array.isArray(p.holes) &&
  p.holes.length <= 64 &&
  p.holes.every(h => ring(h) && ringInside(h, p.outer as [number, number][]));
/**
 * The most points of a relief lattice part. A reference castle's real ground is a 1,200 m frame at 2 m, 601 × 601
 * points (docs/plan/ce-meshless-real-castle-references.md §5.1, decision 2); generated lattices stay at 129 × 129 or
 * less. The ground is read through the lattice, so its size costs memory and parsing, not drawing.
 */
const MAX_RELIEF_LATTICE_POINTS = 640 * 640;
function validRecipeParts(value: unknown): boolean {
  if (!Array.isArray(value) || !value.length || value.length > 256) return false;
  let budget = 0;
  const finiteTree = (v: unknown, depth = 0): boolean => {
    if (++budget > 300000 || depth > 8) return false;
    if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= 1e7;
    if (Array.isArray(v)) return v.length <= 65536 && v.every(x => finiteTree(x, depth + 1));
    if (v && typeof v === "object") return Object.values(v).every(x => finiteTree(x, depth + 1));
    return typeof v === "string" || typeof v === "boolean" || v === undefined;
  };
  return (
    finiteTree(value) &&
    value.every(p => {
      if (
        !record(p) ||
        ![
          "offset",
          "hill",
          "dome",
          "range",
          "trough",
          "pit",
          "crag",
          "spur",
          "scarp",
          "noise",
          "smooth",
          "mask",
          "coarse",
          "correct"
        ].includes(p.kind as string)
      )
        return false;
      if (p.radiusMeters !== undefined && (!((p.radiusMeters as number) > 0) || (p.radiusMeters as number) > 10000))
        return false;
      if (
        p.kind === "noise" &&
        (!((p.wavelengthMeters as number) > 0) ||
          (p.octaves !== undefined &&
            (!Number.isInteger(p.octaves) || (p.octaves as number) < 1 || (p.octaves as number) > 8)))
      )
        return false;
      if (p.kind === "coarse" || p.kind === "correct")
        return (
          point(p.origin) &&
          Number.isInteger(p.columns) &&
          Number.isInteger(p.rows) &&
          (p.columns as number) >= 2 &&
          (p.rows as number) >= 2 &&
          (p.columns as number) * (p.rows as number) <= 65536 &&
          typeof p.spacingMeters === "number" &&
          (p.spacingMeters as number) > 0 &&
          Array.isArray(p.elevationsMeters) &&
          p.elevationsMeters.length === (p.columns as number) * (p.rows as number)
        );
      const fields: Record<string, string[]> = {
        offset: ["meters"],
        hill: ["center", "radiusMeters", "heightMeters"],
        dome: ["center", "radiusMeters", "heightMeters"],
        range: ["points", "radiusMeters", "heightMeters"],
        trough: ["points", "radiusMeters", "depthMeters"],
        pit: ["center", "radiusMeters", "depthMeters"],
        crag: ["center", "topRadiusMeters", "cliffRunMeters", "heightMeters"],
        spur: ["root", "tip", "topWidthMeters", "cliffRunMeters", "heightMeters", "gentleRunMeters"],
        scarp: ["origin", "downhill", "cliffRunMeters", "heightMeters", "gentleRunMeters"],
        noise: ["amplitudeMeters", "wavelengthMeters", "seed"],
        smooth: ["radiusMeters"],
        mask: ["dropMeters"]
      };
      return (
        (fields[p.kind as string] ?? []).every(
          k =>
            k in p &&
            (["center", "root", "tip", "origin", "downhill", "points"].includes(k) || typeof p[k] === "number")
        ) &&
        ["center", "root", "tip", "origin", "downhill"].every(k => p[k] === undefined || point(p[k])) &&
        (p.points === undefined ||
          (Array.isArray(p.points) && p.points.length >= 2 && p.points.length <= 512 && p.points.every(point)))
      );
    })
  );
}
export function validateVectorEnvironment(doc: VectorCityDocument): string[] {
  const appearanceErrors = Object.values(doc.placements)
    .filter(
      p =>
        p.appearance &&
        (!record(p.appearance) ||
          Object.keys(p.appearance).some(k => !["quality", "palette", "activity"].includes(k)) ||
          !["low", "high", "ultra"].includes(p.appearance.quality) ||
          (p.appearance.palette !== undefined && !isMarketPalette(p.appearance.palette)) ||
          (p.appearance.activity !== undefined && !["market-day", "closed"].includes(p.appearance.activity)))
    )
    .map(p => `appearance:${p.id}`);
  const e = doc.environment;
  if (!e) return appearanceErrors;
  if (
    !record(e) ||
    Object.keys(e).some(
      k =>
        ![
          "features",
          "defenses",
          "harbor",
          "ferries",
          "monasteries",
          "guilds",
          "inns",
          "commerce",
          "watermills",
          "landmarks",
          "placedLandmarks",
          "forest",
          "landUse",
          "landscape",
          "terrain",
          "relief",
          "hidden",
          "freeformSource"
        ].includes(k)
    ) ||
    !record(e.features) ||
    Object.keys(e.features).length > 256 ||
    !Array.isArray(e.hidden) ||
    e.hidden.some(id => typeof id !== "string" || !e.features[id])
  )
    return ["environment"];
  const errors: string[] = [
    ...appearanceErrors,
    ...validateVectorDefenses(doc),
    ...validateVectorHarbor(doc),
    ...validateVectorFerries(doc),
    ...validateVectorMonasteries(doc),
    ...validateVectorGuilds(doc),
    ...validateVectorInns(doc),
    ...validateVectorCommerce(doc),
    ...validateVectorWatermills(doc),
    ...validateVectorOpenLandmarks(doc),
    ...validateVectorPlacedLandmarks(doc),
    ...validateVectorForest(doc),
    ...validateVectorLandUse(doc),
    ...validateVectorLandscape(doc)
  ];
  if (e.freeformSource && !parseFreeformCity(JSON.stringify(e.freeformSource)))
    errors.push("environment-freeform-source");
  if (e.terrain) {
    const t = e.terrain;
    if (
      !parseFreeformCity(JSON.stringify(t)) ||
      !validRecipeParts(t.ground?.parts) ||
      !Number.isFinite(t.ground.seed) ||
      t.sculpt.some(
        s =>
          !Number.isFinite(s.radiusMeters) ||
          s.radiusMeters <= 0 ||
          s.radiusMeters > 10000 ||
          Math.abs(s.meters) > 10000
      ) ||
      t.frame.extentMeters !== doc.frame.extentMeters ||
      t.frame.extentMeters > 10000 ||
      t.ground.sampleMeters < 1 ||
      t.ground.parts.length > 256 ||
      t.sculpt.length > 256 ||
      t.plots.length > 10000 ||
      t.ways.length > 2048 ||
      t.rivers.length > 256
    )
      errors.push("environment-terrain");
  }
  if (
    e.relief !== undefined &&
    !validVectorRelief(e.relief, doc.site?.water.flatMap(w => (w.riverPathId ? [] : w.polygons)) ?? [])
  )
    errors.push("environment-relief");
  for (const [id, f] of Object.entries(e.features))
    try {
      if (
        !f ||
        f.id !== id ||
        !/^feature:[A-Za-z0-9:._/-]{1,110}$/.test(id) ||
        Object.keys(f).some(
          k =>
            ![
              "id",
              "kind",
              "boundary",
              "access",
              "entrance",
              "connector",
              "waterAnchor",
              "pathIds",
              "placementIds",
              "pieces",
              "settings",
              "editPolicy"
            ].includes(k)
        ) ||
        !VECTOR_FEATURE_KINDS.includes(f.kind) ||
        !polygon(f.boundary) ||
        !point(f.entrance) ||
        !Array.isArray(f.connector) ||
        f.connector.length < 2 ||
        f.connector.length > 512 ||
        !f.connector.every(point) ||
        !["fixed", "editable"].includes(f.editPolicy)
      )
        throw Error();
      const access = evaluateAnchor(doc.paths[f.access.pathId], f.access);
      if (
        doc.paths[f.access.pathId].role !== "road" ||
        Math.hypot(access[0] - f.connector.at(-1)![0], access[1] - f.connector.at(-1)![1]) > 0.005 ||
        Math.hypot(f.entrance[0] - f.connector[0][0], f.entrance[1] - f.connector[0][1]) > 0.005
      )
        throw Error();
      if (
        !Array.isArray(f.pathIds) ||
        f.pathIds.some(id => !doc.paths[id]) ||
        !Array.isArray(f.placementIds) ||
        f.placementIds.some(id => !doc.placements[id])
      )
        throw Error();
      if (
        !f.settings ||
        Object.keys(f.settings).some(
          k => !["density", "heightMeters", "activity", "culture", "moatWidthMeters"].includes(k)
        ) ||
        !Number.isFinite(f.settings.density) ||
        f.settings.density < 0 ||
        f.settings.density > 1 ||
        !Number.isFinite(f.settings.heightMeters) ||
        f.settings.heightMeters < 1 ||
        f.settings.heightMeters > 60 ||
        !["market-day", "closed"].includes(f.settings.activity) ||
        !["stone", "timber"].includes(f.settings.culture) ||
        !Number.isFinite(f.settings.moatWidthMeters) ||
        f.settings.moatWidthMeters < 0 ||
        f.settings.moatWidthMeters > 20
      )
        throw Error();
      if (f.waterAnchor) {
        if (doc.paths[f.waterAnchor.pathId]?.role !== "river") throw Error();
        evaluateAnchor(doc.paths[f.waterAnchor.pathId], f.waterAnchor);
      }
      if (f.placementIds.some(id => regionsExceed([doc.placements[id].site], [f.boundary], 1e-5))) throw Error();
      if (
        f.editPolicy === "fixed" &&
        (f.pathIds.some(id => doc.paths[id].editPolicy !== "fixed") ||
          f.placementIds.some(id => doc.placements[id].editPolicy !== "fixed"))
      )
        throw Error();
      if (f.kind === "harbor" && !f.waterAnchor) throw Error();
      if (
        f.kind === "bastion" &&
        historicalPeriodIndex(doc.context.historicalPeriod) < historicalPeriodIndex("ageOfExploration")
      )
        throw Error();
      const castleCurtain = f.kind === "castle" ? doc.paths[`${f.id}:curtain`] : undefined;
      const integratedCastle = !!castleCurtain && !pathIsClosed(castleCurtain);
      const foreignWater = allVectorWater({
        ...doc,
        paths: Object.fromEntries(
          Object.entries(doc.paths).filter(
            ([pathId]) => !f.pathIds.includes(pathId) && !(integratedCastle && isTownMoatId(pathId))
          )
        )
      });
      if (regionsOverlap([f.boundary], foreignWater, 1e-5)) throw Error();
      if (integratedCastle && doc.paths[TOWN_MOAT_ID]) {
        const townMoatWater = Object.values(doc.paths)
          .filter(p => isTownMoatId(p.id))
          .map(pathSurface);
        if (regionsOverlap([pathSurface(castleCurtain)], townMoatWater, 1e-5)) throw Error();
        if (f.pieces.some(p => p.role !== "ground" && regionsOverlap([p.polygon], townMoatWater, 1e-5))) throw Error();
        if (f.placementIds.some(id => regionsOverlap([doc.placements[id].site], townMoatWater, 1e-5))) throw Error();
      }
      if (
        f.kind === "harbor" &&
        f.pieces.filter(p => p.role === "ship").some(p => regionsExceed([p.polygon], foreignWater, 1e-5))
      )
        throw Error();
      if (
        !Array.isArray(f.pieces) ||
        f.pieces.length > 1024 ||
        !f.pieces.every(
          p =>
            p &&
            typeof p.id === "string" &&
            p.id.length < 160 &&
            ["ground", "structure", "vegetation", "quay", "ship", "cargo", "stall"].includes(p.role) &&
            polygon(p.polygon) &&
            Number.isFinite(p.heightMeters) &&
            p.heightMeters >= 0 &&
            p.heightMeters <= 100 &&
            /^#[0-9a-f]{6}$/i.test(p.color) &&
            Object.keys(p).every(k => ["id", "role", "polygon", "heightMeters", "color"].includes(k))
        )
      )
        throw Error();
      if (f.kind !== "harbor" && f.pieces.some(p => regionsExceed([p.polygon], [f.boundary], 1e-5))) throw Error();
      if (
        !containsRegion([f.boundary], f.entrance) &&
        !f.boundary.outer.some(p => Math.hypot(p[0] - f.entrance[0], p[1] - f.entrance[1]) < 0.005)
      ) {
        // Entrances may lie on an edge, whose boundary convention is implementation dependent.
        if (
          regionBoolean(
            [
              {
                outer: [
                  [f.entrance[0] - 0.001, f.entrance[1] - 0.001],
                  [f.entrance[0] + 0.001, f.entrance[1] - 0.001],
                  [f.entrance[0] + 0.001, f.entrance[1] + 0.001],
                  [f.entrance[0] - 0.001, f.entrance[1] + 0.001]
                ],
                holes: []
              }
            ],
            [f.boundary],
            "intersection"
          ).length === 0
        )
          throw Error();
      }
    } catch {
      errors.push(`feature:${id}`);
    }
  return errors;
}

const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const reliefPoint = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(finite);
/** Shape check of the natural relief: bounded part and earthwork lists of finite numbers. */
const reliefRing = (v: unknown, max: number) =>
  Array.isArray(v) && v.length >= 3 && v.length <= max && v.every(reliefPoint);

function validRockFace(v: unknown): boolean {
  if (!record(v)) return false;
  if (v.kind === "cliff")
    return (
      finite(v.batterDegrees) &&
      (v.batterDegrees as number) >= 30 &&
      (v.batterDegrees as number) < 90 &&
      finite(v.talusRunMeters) &&
      (v.talusRunMeters as number) >= 0 &&
      finite(v.talusDropShare) &&
      (v.talusDropShare as number) >= 0 &&
      (v.talusDropShare as number) <= 0.9 &&
      (v.bandMeters === undefined || (finite(v.bandMeters) && (v.bandMeters as number) >= 2)) &&
      (v.ledgeRunMeters === undefined || (finite(v.ledgeRunMeters) && (v.ledgeRunMeters as number) > 0))
    );
  if (v.kind === "steep")
    return finite(v.slopeDegrees) && (v.slopeDegrees as number) >= 5 && (v.slopeDegrees as number) < 90;
  return v.kind === "slope" && finite(v.runMeters) && (v.runMeters as number) > 0;
}

/** A castle's scarp (castle scarp §7.3): a simple closed ring with a footing and a toe at each point, a profile within
 * its bounds, and closed openings. */
function validScarp(w: Record<string, unknown>): boolean {
  const ring = w.ring,
    within = (v: unknown, [lo, hi]: readonly [number, number]) =>
      finite(v) && (v as number) >= lo && (v as number) <= hi;
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > SCARP_LIMITS.maxPoints || !ring.every(reliefPoint))
    return false;
  const n = ring.length;
  if (!Array.isArray(w.levelsMeters) || w.levelsMeters.length !== n || !w.levelsMeters.every(finite)) return false;
  if (
    !Array.isArray(w.toeMeters) ||
    w.toeMeters.length !== n ||
    !w.toeMeters.every(t => within(t, SCARP_LIMITS.toeMeters))
  )
    return false;
  if (
    w.dropLimitMeters !== undefined &&
    (!Array.isArray(w.dropLimitMeters) ||
      w.dropLimitMeters.length !== n ||
      !w.dropLimitMeters.every(v => v === null || within(v, SCARP_LIMITS.dropLimitMeters)))
  )
    return false;
  if (
    !within(w.bermMeters, SCARP_LIMITS.bermMeters) ||
    !within(w.faceDegrees, SCARP_LIMITS.faceDegrees) ||
    !within(w.faceMeters, SCARP_LIMITS.faceMeters) ||
    !within(w.slopeDegrees, SCARP_LIMITS.slopeDegrees) ||
    (w.floorMeters !== undefined && !finite(w.floorMeters)) ||
    (w.face !== undefined && !["masonry", "rock", "earth"].includes(w.face as string))
  )
    return false;
  if (
    w.openings !== undefined &&
    (!Array.isArray(w.openings) ||
      w.openings.length > SCARP_LIMITS.maxOpenings ||
      !w.openings.every(
        o => Array.isArray(o) && o.length >= 3 && o.length <= SCARP_LIMITS.maxOpeningPoints && o.every(reliefPoint)
      ))
  )
    return false;
  return simpleContour(ring as Point[], true);
}

/** A rock mass (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §6.4): 96 brow points, 3 terraces at most. */
function validRockMass(part: unknown): boolean {
  if (!record(part)) return false;
  const brow = part.brow;
  if (typeof part.id !== "string" || !reliefRing(brow, 96) || !finite(part.summitMeters)) return false;
  const edges = (brow as unknown[]).length;
  if (!validRockFace(part.defaultFace) || !Array.isArray(part.faces) || part.faces.length > edges) return false;
  for (const f of part.faces as unknown[])
    if (
      !record(f) ||
      !Number.isInteger(f.from) ||
      !Number.isInteger(f.to) ||
      (f.from as number) < 0 ||
      (f.to as number) < 0 ||
      (f.from as number) >= edges ||
      (f.to as number) >= edges ||
      !validRockFace(f.face)
    )
      return false;
  if (part.terraces !== undefined) {
    if (!Array.isArray(part.terraces) || part.terraces.length > 3) return false;
    for (const t of part.terraces as unknown[])
      if (
        !record(t) ||
        !reliefRing(t.brow, 96) ||
        !finite(t.levelMeters) ||
        (t.levelMeters as number) > (part.summitMeters as number) ||
        (t.face !== undefined && !validRockFace(t.face))
      )
        return false;
  }
  if (part.access !== undefined) {
    if (!Array.isArray(part.access) || part.access.length > 4) return false;
    for (const a of part.access as unknown[])
      if (
        !record(a) ||
        !Array.isArray(a.line) ||
        a.line.length < 2 ||
        a.line.length > 64 ||
        !a.line.every(reliefPoint) ||
        !finite(a.widthMeters) ||
        (a.widthMeters as number) <= 0 ||
        !finite(a.gradePercent) ||
        (a.gradePercent as number) <= 0 ||
        (a.gradePercent as number) > 100 ||
        (a.startMeters !== undefined &&
          (!finite(a.startMeters) || (a.startMeters as number) > (part.summitMeters as number))) ||
        (a.sideDegrees !== undefined &&
          (!finite(a.sideDegrees) || (a.sideDegrees as number) < 10 || (a.sideDegrees as number) > 80))
      )
        return false;
  }
  if (part.accessBearing !== undefined && !finite(part.accessBearing)) return false;
  if (part.spurs !== undefined) {
    if (!Array.isArray(part.spurs) || part.spurs.length > 4) return false;
    for (const s of part.spurs as unknown[])
      if (
        !record(s) ||
        !Array.isArray(s.line) ||
        s.line.length < 2 ||
        s.line.length > 64 ||
        !s.line.every(reliefPoint) ||
        !finite(s.startMeters) ||
        (s.startMeters as number) > (part.summitMeters as number) ||
        !finite(s.gradePercent) ||
        (s.gradePercent as number) <= 0 ||
        (s.gradePercent as number) > 100 ||
        !finite(s.crestWidthMeters) ||
        (s.crestWidthMeters as number) <= 0 ||
        !finite(s.flankDegrees) ||
        (s.flankDegrees as number) < 10 ||
        (s.flankDegrees as number) > 80
      )
        return false;
  }
  if (part.crown !== undefined) {
    const c = part.crown;
    if (!record(c) || !finite(c.dropMeters) || !finite(c.runMeters) || (c.dropMeters as number) < 0) return false;
    if ((c.runMeters as number) <= 0) return false;
    if (
      c.cliffRunMeters !== undefined &&
      (!finite(c.cliffRunMeters) ||
        (c.cliffRunMeters as number) <= 0 ||
        (c.cliffRunMeters as number) > (c.runMeters as number))
    )
      return false;
  }
  if (part.roughness !== undefined) {
    const r = part.roughness;
    if (
      !record(r) ||
      !finite(r.browMeters) ||
      !finite(r.faceMeters) ||
      !finite(r.seed) ||
      (r.browMeters as number) < 0 ||
      (r.faceMeters as number) < 0
    )
      return false;
  }
  return true;
}

/** `stillWater`: the sea's and lakes' polygons, which a castle's outpost may not stand on (scattered castle §6.1). */
function validVectorRelief(r: unknown, stillWater: VectorPolygon[]): boolean {
  if (!record(r)) return false;
  const v = r as Record<string, unknown>;
  if (
    Object.keys(v).some(
      k =>
        ![
          "version",
          "source",
          "seed",
          "template",
          "parts",
          "earthworks",
          "channelMode",
          "shoreMode",
          "waterLevels",
          "waterSources",
          "floodLevelMeters"
        ].includes(k)
    )
  )
    return false;
  if (v.version !== 1 || !["settings", "fmg"].includes(v.source as string) || !finite(v.seed)) return false;
  if (v.channelMode !== undefined && v.channelMode !== "carve-valley" && v.channelMode !== "follow-heightmap")
    return false;
  if (v.shoreMode !== undefined && v.shoreMode !== "ease-land" && v.shoreMode !== "heightmap-level") return false;
  if (
    v.floodLevelMeters !== undefined &&
    (!finite(v.floodLevelMeters) || (v.floodLevelMeters as number) < -100 || (v.floodLevelMeters as number) > 500)
  )
    return false;
  if (v.waterSources !== undefined) {
    if (!Array.isArray(v.waterSources) || v.waterSources.length > 16) return false;
    for (const s of v.waterSources as unknown[]) {
      if (!record(s)) return false;
      const ws = s as Record<string, unknown>;
      if (Object.keys(ws).some(k => !["id", "position", "discharge", "kind"].includes(k))) return false;
      if (typeof ws.id !== "string" || !ws.id || ws.id.length > 128) return false;
      if (!reliefPoint(ws.position)) return false;
      if (!finite(ws.discharge) || (ws.discharge as number) < 0.1 || (ws.discharge as number) > 200) return false;
      if (ws.kind !== undefined && ws.kind !== "spring" && ws.kind !== "inflow") return false;
    }
  }
  if (v.waterLevels !== undefined) {
    if (!record(v.waterLevels)) return false;
    const entries = Object.entries(v.waterLevels);
    if (entries.length > 64) return false;
    for (const [key, level] of entries) {
      if (
        !key ||
        key.length > 128 ||
        ["__proto__", "constructor", "prototype"].includes(key) ||
        !finite(level) ||
        Math.abs(level as number) > 1e5
      )
        return false;
    }
  }
  if (!Array.isArray(v.parts) || v.parts.length > 64 || !Array.isArray(v.earthworks) || v.earthworks.length > 256)
    return false;
  const kinds = [
    "offset",
    "hill",
    "dome",
    "range",
    "trough",
    "pit",
    "crag",
    "spur",
    "scarp",
    "noise",
    "preset",
    "lattice",
    "castle-landform",
    "rock-mass"
  ];
  if ((v.parts as unknown[]).filter(p => record(p) && p.kind === "rock-mass").length > 4) return false;
  for (const part of v.parts as unknown[]) {
    if (!record(part) || !kinds.includes((part as { kind: string }).kind)) return false;
    // A lattice carries its own size cap below, and its heights are checked one by one, so only the other parts are
    // held to the text length.
    if ((part as { kind: string }).kind !== "lattice") {
      const text = JSON.stringify(part);
      if (text.length > 200000 || /null|NaN|Infinity/.test(text)) return false;
    }
    if ((part as { kind: string }).kind === "castle-landform") {
      const c = part as Record<string, unknown>;
      if (
        !["low-hill", "steep-hill", "cliff-crag"].includes(c.variant as string) ||
        !reliefPoint(c.center) ||
        !finite(c.summitRadiusMeters) ||
        !finite(c.baseRadiusMeters) ||
        !finite(c.riseMeters) ||
        !finite(c.approachRadians) ||
        (c.summitRadiusMeters as number) <= 0 ||
        (c.baseRadiusMeters as number) <= (c.summitRadiusMeters as number) ||
        (c.riseMeters as number) <= 0 ||
        (c.riseMeters as number) > 60 ||
        (c.summitPolygon !== undefined &&
          (!Array.isArray(c.summitPolygon) ||
            c.summitPolygon.length < 3 ||
            c.summitPolygon.length > 64 ||
            !c.summitPolygon.every(reliefPoint))) ||
        (c.front !== undefined &&
          (!record(c.front) ||
            !finite((c.front as Record<string, unknown>).lengthMeters) ||
            !finite((c.front as Record<string, unknown>).halfWidthMeters) ||
            ((c.front as Record<string, number>).lengthMeters as number) <= 0 ||
            ((c.front as Record<string, number>).halfWidthMeters as number) <= 0 ||
            ((c.front as Record<string, unknown>).origin !== undefined &&
              !reliefPoint((c.front as Record<string, unknown>).origin))))
      )
        return false;
    }
    if ((part as { kind: string }).kind === "rock-mass" && !validRockMass(part)) return false;
    if ((part as { kind: string }).kind === "lattice") {
      const l = part as {
        origin: unknown;
        columns: unknown;
        rows: unknown;
        elevationsMeters: unknown;
        spacingMeters: unknown;
      };
      if (
        !reliefPoint(l.origin) ||
        !Number.isInteger(l.columns) ||
        !Number.isInteger(l.rows) ||
        (l.columns as number) < 2 ||
        (l.rows as number) < 2 ||
        (l.columns as number) * (l.rows as number) > MAX_RELIEF_LATTICE_POINTS ||
        !finite(l.spacingMeters) ||
        (l.spacingMeters as number) <= 0 ||
        !Array.isArray(l.elevationsMeters) ||
        l.elevationsMeters.length !== (l.columns as number) * (l.rows as number) ||
        !l.elevationsMeters.every(finite)
      )
        return false;
    }
  }
  for (const e of v.earthworks as unknown[]) {
    if (!record(e)) return false;
    const w = e as Record<string, unknown>;
    if (typeof w.id !== "string") return false;
    if (w.kind === "mound") {
      if (
        !reliefPoint(w.center) ||
        !finite(w.summitMeters) ||
        !finite(w.summitRadiusMeters) ||
        !finite(w.baseRadiusMeters) ||
        !((w.baseRadiusMeters as number) > (w.summitRadiusMeters as number)) ||
        (w.summitRadiusMeters as number) < 0
      )
        return false;
    } else if (w.kind === "platform") {
      if (
        !Array.isArray(w.outline) ||
        w.outline.length < 3 ||
        w.outline.length > 1024 ||
        !w.outline.every(reliefPoint) ||
        !finite(w.levelMeters) ||
        (w.edge !== "cliff" && w.edge !== "slope") ||
        !finite(w.runMeters) ||
        (w.runMeters as number) < 0 ||
        (w.ramp !== undefined &&
          (!Array.isArray(w.ramp) || w.ramp.length < 2 || w.ramp.length > 4096 || !w.ramp.every(reliefPoint))) ||
        (w.rampRunMeters !== undefined && (!finite(w.rampRunMeters) || (w.rampRunMeters as number) < 0)) ||
        (w.face !== undefined && !["masonry", "rock", "earth"].includes(w.face as string))
      )
        return false;
    } else if (w.kind === "ditch") {
      if (
        !Array.isArray(w.line) ||
        w.line.length < 2 ||
        w.line.length > 4096 ||
        !w.line.every(reliefPoint) ||
        typeof w.closed !== "boolean" ||
        !finite(w.widthMeters) ||
        !finite(w.floorWidthMeters) ||
        !finite(w.floorMeters) ||
        (w.floorsMeters !== undefined &&
          (!Array.isArray(w.floorsMeters) ||
            w.floorsMeters.length !== w.line.length ||
            !w.floorsMeters.every(finite))) ||
        !((w.widthMeters as number) > (w.floorWidthMeters as number)) ||
        (w.floorWidthMeters as number) < 0
      )
        return false;
    } else if (w.kind === "scarp") {
      if (!validScarp(w)) return false;
    } else if (w.kind === "road-grade") {
      if (
        !Array.isArray(w.line) ||
        w.line.length < 2 ||
        w.line.length > 512 ||
        !w.line.every(reliefPoint) ||
        !Array.isArray(w.elevationsMeters) ||
        w.elevationsMeters.length !== w.line.length ||
        !w.elevationsMeters.every(finite) ||
        !finite(w.widthMeters) ||
        (w.widthMeters as number) <= 0 ||
        (w.widthMeters as number) > 30 ||
        !finite(w.bankWidthMeters) ||
        (w.bankWidthMeters as number) < 0 ||
        (w.bankWidthMeters as number) > 40 ||
        (w.maxCutMeters !== undefined &&
          (!finite(w.maxCutMeters) || (w.maxCutMeters as number) < 0 || (w.maxCutMeters as number) > 15)) ||
        (w.pathId !== undefined && (typeof w.pathId !== "string" || !w.pathId || w.pathId.length > 128)) ||
        (w.maxFillMeters !== undefined &&
          (!finite(w.maxFillMeters) || (w.maxFillMeters as number) < 0 || (w.maxFillMeters as number) > 15))
      )
        return false;
    } else return false;
  }
  // A stepped castle's tiers (stepped castle §5.4): their ids, order and roles, and floors that neither overlap nor
  // leave a sliver of natural ground between them.
  const overlaps = (a: Point[], b: Point[], minArea: number) =>
    regionsOverlap([{ outer: a, holes: [] }], [{ outer: b, holes: [] }], minArea);
  if (castleTierProblems(v.earthworks as VectorEarthwork[], overlaps).length) return false;
  // The scattered castle's outposts (scattered castle §6.1): their ids, floors, overlaps and the sea or a lake under them.
  return (
    castleOutpostProblems(v.earthworks as VectorEarthwork[], {
      overlaps,
      inStillWater: (outline, minArea) => regionsOverlap([{ outer: outline, holes: [] }], stillWater, minArea)
    }).length === 0
  );
}
