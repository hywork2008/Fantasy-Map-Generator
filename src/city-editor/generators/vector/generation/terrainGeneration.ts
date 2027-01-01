import { type GenerationTimingObserver, generationTiming } from "@/city-editor/generators/generationTiming";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { validateVectorForest } from "@/city-editor/generators/vector/forest";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { resolveFortReliefClass } from "@/city-editor/generators/vector/terrain/fortReliefClass";
import {
  applyHeightmapErosion,
  applyHeightmapOps,
  createHeightmapGrid,
  fbm2d,
  gridToLatticePart,
  type HeightmapGrid,
  TERRAIN_STANDARD_GRID_SIZE
} from "@/city-editor/generators/vector/terrain/heightmapEngine";
import {
  deriveHeightmapHydrology,
  extractThresholdPolygons
} from "@/city-editor/generators/vector/terrain/heightmapHydrology";
import {
  buildNaturalFortGround,
  NATURAL_FORT_GRID_SIZE
} from "@/city-editor/generators/vector/terrain/naturalFortGround";
import {
  buildTerrainArchetypePlan,
  type TerrainArchetypePlan
} from "@/city-editor/generators/vector/terrain/terrainArchetypes";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { BurgSiteDescriptor, BurgSiteTerrain } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { ForestSettings } from "@/city-editor/types/contracts/forest";
import type {
  FortReliefClass,
  FortTerrainArchetype,
  TerrainArchetype,
  TerrainReliefClass
} from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type {
  FortGroundChoice,
  VectorGenerationSettings,
  VectorPolygon,
  VectorTerrainTaskSettings
} from "@/city-editor/types/vector/generation";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { vectorTreesGrow } from "./forest";
import { vectorInputFromDescriptor } from "./input";
import {
  buildNaturalFort,
  type FortExit,
  isJapaneseCastle,
  recordWithoutCastle,
  siteHillCastle,
  siteNaturalFort
} from "./naturalFort";
import { type NaturalFortSite, suitsFort } from "./naturalFortSite";
import type { VectorGenerationResult } from "./pipeline";

/** The Terrain mode archetype nearest to a fort's landform, which the document's terrain summary names. */
const TERRAIN_OF_LANDFORM: Record<FortTerrainArchetype, TerrainArchetype> = {
  "ridge-crest": "mountain-range",
  "spur-fort": "river-confluence",
  "river-bend": "omega-meander",
  "escarpment-edge": "escarpment-cliff",
  "cuesta-crest": "escarpment-cliff",
  mesa: "escarpment-cliff",
  "mountain-pass": "mountain-pass",
  "coastal-headland": "coastal-headland",
  "crag-and-tail": "isolated-crag",
  "summit-crag": "isolated-crag",
  pinnacle: "isolated-crag",
  "lowland-moated": "alluvial-plain"
};

/** A fort's landform laid on `grid`, as a plan the rest of the generation reads. */
function fortGroundPlan(
  /** The generation's seed, and the land's where another is drawn: the relief class stays the generation's. */
  seed: string,
  landSeed: string,
  fort: FortGroundChoice,
  extentMeters: number,
  reliefScale: number,
  grid: HeightmapGrid,
  lowered: number
): TerrainArchetypePlan {
  const asked = FORT_RELIEF_ORDER.indexOf(resolveFortReliefClass(seed, fort.landform, fort.reliefClass)),
    reliefClass = FORT_RELIEF_ORDER[Math.max(0, asked - lowered)],
    ground = buildNaturalFortGround({
      seed: landSeed,
      landform: fort.landform,
      reliefClass,
      extentMeters,
      reliefScale,
      river: fort.river,
      sea: fort.sea
    });
  grid.elevations.set(ground.grid.elevations);
  return {
    archetype: TERRAIN_OF_LANDFORM[fort.landform],
    reliefClass: fort.landform === "lowland-moated" ? "lowland" : reliefClass,
    waterPreset: ground.hasSea ? "coast" : ground.river ? "river" : "none",
    seaSide: "east",
    riverCount: ground.river ? 1 : 0,
    ops: [],
    ...(ground.hasSea
      ? { standingWater: { waterLevelMeters: 0, minLakeAreaMeters2: 1200, minIslandAreaMeters2: 280 } }
      : {}),
    ...(ground.river
      ? {
          riverOptions: {
            mode: "guided",
            guideLines: [ground.river],
            guideSearchHalfWidthMeters: 18,
            minLengthMeters: 160
          }
        }
      : {})
  };
}

const DEFAULT_TERRAIN_EXTENT_METERS = 1200;
const STEEP_SLOPE_FOREST_CUTOFF = 0.7;
const MIN_WOODLAND_PATCH_AREA_M2 = 450;
const MAX_WOODLAND_PATCHES = 48;
const CASTLE_CLEARING_METERS = 45;
const ROAD_CLEARING_METERS = 12;

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function ringBBox(ring: readonly Point[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function boxesTouch(a: BBox, b: BBox, pad = 0): boolean {
  return a.maxX + pad >= b.minX && b.maxX + pad >= a.minX && a.maxY + pad >= b.minY && b.maxY + pad >= a.minY;
}

function hashReliefSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 1;
}

export function classifyReliefRange(elevations: Float32Array): {
  minMeters: number;
  maxMeters: number;
  reliefClass: TerrainReliefClass;
} {
  let minMeters = Infinity;
  let maxMeters = -Infinity;
  for (const h of elevations) {
    if (h < minMeters) minMeters = h;
    if (h > maxMeters) maxMeters = h;
  }
  if (!Number.isFinite(minMeters) || !Number.isFinite(maxMeters)) {
    return { minMeters: 0, maxMeters: 0, reliefClass: "lowland" };
  }
  const range = maxMeters - minMeters;
  const reliefClass: TerrainReliefClass =
    range < 24 ? "lowland" : range < 60 ? "hill" : range < 115 ? "upland" : "mountain";
  return { minMeters, maxMeters, reliefClass };
}

function classifyFmgTerrainArchetype(
  descriptor: BurgSiteDescriptor,
  reliefClass: TerrainReliefClass
): TerrainArchetype {
  if (descriptor.waterbody?.kind === "ocean") return "coastal-headland";
  if (descriptor.waterbody?.kind === "lake") return "lakeside";
  if (descriptor.rivers.length >= 2) return "river-confluence";
  if (reliefClass === "mountain") return "mountain-range";
  if (reliefClass === "upland") return "escarpment-cliff";
  if (reliefClass === "hill") return "rolling-hills";
  return "alluvial-plain";
}

function upsampleFmgHeightfieldToGrid(
  heightfield: BurgSiteTerrain["heightfield"],
  grid: HeightmapGrid,
  reliefScale: number
): Float32Array {
  const { size, spacingMeters, elevationsMeters, waterMask } = heightfield;
  const half = ((size - 1) * spacingMeters) / 2;
  const erosionMask = new Float32Array(grid.elevations.length).fill(1);
  if (size < 2 || elevationsMeters.length < size * size) return erosionMask;

  for (let r = 0; r < grid.rows; r++) {
    const wy = grid.origin[1] + r * grid.spacingMeters;
    const fy = Math.max(0, Math.min(size - 1.0001, (wy + half) / (spacingMeters || 1)));
    const r0 = Math.floor(fy);
    const r1 = Math.min(size - 1, r0 + 1);
    const ty = fy - r0;
    for (let c = 0; c < grid.columns; c++) {
      const wx = grid.origin[0] + c * grid.spacingMeters;
      const fx = Math.max(0, Math.min(size - 1.0001, (wx + half) / (spacingMeters || 1)));
      const c0 = Math.floor(fx);
      const c1 = Math.min(size - 1, c0 + 1);
      const tx = fx - c0;

      const h00 = elevationsMeters[r0 * size + c0] ?? 0;
      const h10 = elevationsMeters[r0 * size + c1] ?? h00;
      const h01 = elevationsMeters[r1 * size + c0] ?? h00;
      const h11 = elevationsMeters[r1 * size + c1] ?? h10;
      const interp = h00 * (1 - tx) * (1 - ty) + h10 * tx * (1 - ty) + h01 * (1 - tx) * ty + h11 * tx * ty;
      const idx = r * grid.columns + c;
      grid.elevations[idx] = interp * reliefScale;

      const w00 = waterMask[r0 * size + c0] ?? 0;
      const w10 = waterMask[r0 * size + c1] ?? 0;
      const w01 = waterMask[r1 * size + c0] ?? 0;
      const w11 = waterMask[r1 * size + c1] ?? 0;
      if (w00 + w10 + w01 + w11 >= 2) erosionMask[idx] = 0.05;
    }
  }
  return erosionMask;
}

export function applyTerrainWoodland(
  doc: VectorCityDocument,
  grid: HeightmapGrid,
  seed: string,
  forestInput?: Partial<ForestSettings>,
  timed?: (phase: string) => void
): void {
  const forestSetting: ForestSettings = {
    version: 1,
    mode: forestInput?.mode ?? "surroundings",
    density: forestInput?.density ?? "standard"
  };
  if (forestSetting.mode !== "surroundings") return;

  const climateCarrier: VectorCityDocument = {
    ...doc,
    context: {
      ...doc.context,
      requestedSettings: {
        forestSettings: forestSetting
      } as unknown as VectorCityDocument["context"]["requestedSettings"]
    }
  };
  if (!vectorTreesGrow(climateCarrier)) return;

  // Rasterize water & steep cliff exclusion onto a grid mask in O(segments + bbox) so woodland contours clear water quickly.
  const { columns, rows, spacingMeters, origin, elevations } = grid;
  const total = columns * rows;
  const suitability = new Float32Array(total).fill(-1);
  const wetMask = new Uint8Array(total);
  const seedNum = hashReliefSeed(`woodland:${seed}`);

  const markDisk = (wx: number, wy: number, radiusMeters: number) => {
    const cr = Math.ceil(radiusMeters / spacingMeters);
    const colCenter = Math.round((wx - origin[0]) / spacingMeters);
    const rowCenter = Math.round((wy - origin[1]) / spacingMeters);
    const r0 = Math.max(0, rowCenter - cr);
    const r1 = Math.min(rows - 1, rowCenter + cr);
    const c0 = Math.max(0, colCenter - cr);
    const c1 = Math.min(columns - 1, colCenter + cr);
    const r2 = radiusMeters * radiusMeters;
    for (let r = r0; r <= r1; r++) {
      const dy = origin[1] + r * spacingMeters - wy;
      for (let c = c0; c <= c1; c++) {
        const dx = origin[0] + c * spacingMeters - wx;
        if (dx * dx + dy * dy <= r2) wetMask[r * columns + c] = 1;
      }
    }
  };

  for (const path of Object.values(doc.paths)) {
    if (path.role !== "river" || path.source.kind !== "curve") continue;
    const clearance = Math.max(path.width.leftMeters, path.width.rightMeters, 6) + spacingMeters * 1.4;
    for (const seg of path.source.segments) {
      const len = Math.hypot(seg.to[0] - seg.from[0], seg.to[1] - seg.from[1]);
      const steps = Math.max(1, Math.ceil(len / (spacingMeters * 0.75)));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        let wx: number;
        let wy: number;
        if (seg.kind === "cubic") {
          wx =
            u * u * u * seg.from[0] +
            3 * u * u * t * seg.control1[0] +
            3 * u * t * t * seg.control2[0] +
            t * t * t * seg.to[0];
          wy =
            u * u * u * seg.from[1] +
            3 * u * u * t * seg.control1[1] +
            3 * u * t * t * seg.control2[1] +
            t * t * t * seg.to[1];
        } else {
          wx = seg.from[0] + (seg.to[0] - seg.from[0]) * t;
          wy = seg.from[1] + (seg.to[1] - seg.from[1]) * t;
        }
        markDisk(wx, wy, clearance);
      }
    }
  }

  const waterLevels = doc.environment?.relief?.waterLevels ?? {};
  for (const w of doc.site?.water ?? []) {
    if (w.riverPathId) continue;
    const level = waterLevels[w.id] ?? 0;
    for (const poly of w.polygons) {
      const box = ringBBox(poly.outer);
      const r0 = Math.max(0, Math.floor((box.minY - origin[1]) / spacingMeters) - 1);
      const r1 = Math.min(rows - 1, Math.ceil((box.maxY - origin[1]) / spacingMeters) + 1);
      const c0 = Math.max(0, Math.floor((box.minX - origin[0]) / spacingMeters) - 1);
      const c1 = Math.min(columns - 1, Math.ceil((box.maxX - origin[0]) / spacingMeters) + 1);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (elevations[r * columns + c] <= level + 0.6) {
            markDisk(origin[0] + c * spacingMeters, origin[1] + r * spacingMeters, spacingMeters * 1.2);
          }
        }
      }
    }
  }

  // A castle keeps the ground before its walls open, and its road is no forest path.
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "road" && path.role !== "wall") continue;
    const clear = path.role === "wall" ? CASTLE_CLEARING_METERS : ROAD_CLEARING_METERS;
    const line = samplePath(path).map(s => s.point);
    line.forEach((b, i) => {
      // A straight stretch is sampled at its ends alone.
      const a = line[Math.max(0, i - 1)],
        steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (clear / 2)));
      for (let k = 1; k <= steps; k++)
        markDisk(a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps, clear);
    });
  }
  const castle = doc.environment?.features[CASTLE_FEATURE_ID]?.boundary.outer;
  if (castle)
    for (let idx = 0; idx < total; idx++)
      if (
        pointInPolygon(
          [origin[0] + (idx % columns) * spacingMeters, origin[1] + Math.floor(idx / columns) * spacingMeters],
          castle
        )
      )
        wetMask[idx] = 1;

  const threshold = forestSetting.density === "dense" ? -0.16 : forestSetting.density === "sparse" ? 0.16 : 0.0;

  for (let row = 1; row < rows - 1; row++) {
    const wy = origin[1] + row * spacingMeters;
    const ySpan = 2 * spacingMeters;
    for (let col = 1; col < columns - 1; col++) {
      const idx = row * columns + col;
      if (wetMask[idx]) continue;

      const gx = (elevations[idx + 1] - elevations[idx - 1]) / (2 * spacingMeters);
      const gy = (elevations[idx + columns] - elevations[idx - columns]) / ySpan;
      const slope = Math.hypot(gx, gy);
      if (slope >= STEEP_SLOPE_FOREST_CUTOFF) continue;

      const wx = origin[0] + col * spacingMeters;
      const macro = fbm2d(wx, wy, 190, seedNum);
      const detail = fbm2d(wx, wy, 85, seedNum + 37) * 0.38;
      const slopePenalty = slope > 0.5 ? ((slope - 0.5) / (STEEP_SLOPE_FOREST_CUTOFF - 0.5)) * 0.35 : 0;
      const alpinePenalty = elevations[idx] > 125 ? Math.min(0.6, (elevations[idx] - 125) / 80) : 0;
      suitability[idx] = macro + detail - slopePenalty - alpinePenalty;
    }
  }
  timed?.("terrain/woodland/field");

  let regions = extractThresholdPolygons(grid, suitability, threshold, MIN_WOODLAND_PATCH_AREA_M2, 120, 1);
  if (regions.length > MAX_WOODLAND_PATCHES) {
    regions = regions
      .map(r => ({ r, area: regionArea(r) }))
      .sort((a, b) => b.area - a.area)
      .slice(0, MAX_WOODLAND_PATCHES)
      .map(x => x.r);
  }
  timed?.("terrain/woodland/contour");

  const water = allVectorWater(doc);
  if (water.length && regions.length && regionsOverlap(regions, water, 0.5)) {
    const waterBoxes = water.map(w => ringBBox(w.outer));
    const clipped: VectorPolygon[] = [];
    for (const r of regions) {
      const box = ringBBox(r.outer);
      const hits = water.filter((_, j) => boxesTouch(box, waterBoxes[j], 1));
      if (!hits.length) {
        clipped.push(r);
        continue;
      }
      try {
        if (!regionsOverlap([r], hits, 0.5)) {
          clipped.push(r);
        } else {
          for (const sub of regionBoolean([r], hits, "difference")) {
            if (regionArea(sub) >= MIN_WOODLAND_PATCH_AREA_M2) clipped.push(sub);
          }
        }
      } catch {
        // Drop overlapping fragment if clipping degenerates.
      }
    }
    regions = clipped;
  }

  const areaM2 = regions.reduce((sum, r) => sum + regionArea(r), 0);
  doc.environment = doc.environment ?? { features: {}, hidden: [] };
  doc.environment.forest = {
    mode: forestSetting.mode,
    density: forestSetting.density,
    regions,
    areaM2
  };
  if (validateVectorForest(doc).length) {
    doc.environment.forest = {
      mode: forestSetting.mode,
      density: forestSetting.density,
      regions: [],
      areaM2: 0
    };
  }
  timed?.("terrain/woodland/water-validate");
}

/** Where a road first leaves the map on its way out from the middle; undefined where it stays well within it. */
function roadExit(line: Point[], half: number): Point | undefined {
  const reach = (p: Point) => Math.max(Math.abs(p[0]), Math.abs(p[1])),
    out = reach(line[0]) <= reach(line.at(-1)!) ? line : [...line].reverse(),
    k = out.findIndex(p => reach(p) >= half);
  if (k === 0) return undefined;
  if (k < 0) return reach(out.at(-1)!) >= half * 0.9 ? out.at(-1) : undefined;
  const a = out[k - 1],
    b = out[k];
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 20; i++) {
    const t = (lo + hi) / 2;
    if (reach([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) < half) lo = t;
    else hi = t;
  }
  return [a[0] + (b[0] - a[0]) * hi, a[1] + (b[1] - a[1]) * hi];
}

interface TerrainGround {
  doc: VectorCityDocument;
  grid: HeightmapGrid;
  plan?: TerrainArchetypePlan;
  /** Where an FMG burg's roads leave the map. */
  exits?: FortExit[];
}

/** The land of `landSeed` with its waters, nothing built or growing on it. */
function layTerrainGround(
  settings: VectorTerrainTaskSettings,
  landSeed: string,
  extentMeters: number,
  reliefScale: number,
  isFmgAuto: boolean,
  /** Relief classes a fort's land stands lower than asked. */
  lowered = 0
): TerrainGround {
  const grid = createHeightmapGrid(
    [0, 0],
    extentMeters,
    settings.fort ? NATURAL_FORT_GRID_SIZE : TERRAIN_STANDARD_GRID_SIZE
  );
  let doc: VectorCityDocument;
  let plan: TerrainArchetypePlan | undefined;
  const exits: FortExit[] = [];

  if (isFmgAuto && settings.descriptor) {
    const fmgInput = vectorInputFromDescriptor(settings.descriptor, { curvedRivers: true });
    doc = createVectorDocument(settings.seed, fmgInput.frame.extentMeters);
    doc.context.historicalPeriod = settings.historicalPeriod ?? fmgInput.context.historicalPeriod;

    for (const [id, path] of Object.entries(fmgInput.paths)) {
      if (path.role === "river") doc.paths[id] = structuredClone(path);
      if (path.role !== "road") continue;
      const point = roadExit(
        samplePath(path).map(s => s.point),
        extentMeters / 2
      );
      // Two of its roads leaving side by side are one here.
      if (point && !exits.some(e => Math.hypot(e.point[0] - point[0], e.point[1] - point[1]) < 40))
        exits.push({ id, point });
    }
    doc.site = {
      ...structuredClone(fmgInput.site!),
      domain: [],
      fixedPaths: [],
      crossings: []
    };

    const erosionMask = upsampleFmgHeightfieldToGrid(settings.descriptor.terrain.heightfield, grid, reliefScale);
    applyHeightmapOps(
      grid,
      [
        {
          kind: "noise",
          amplitudeMeters: Math.min(4, Math.max(1.2, extentMeters * 0.0025)) * reliefScale,
          wavelengthMeters: 110,
          octaves: 3
        }
      ],
      `${landSeed}:fmg-upsample`
    );
    applyHeightmapErosion(grid, {
      hydroIterations: 2,
      hydroStrength: 0.35,
      thermalIterations: 1,
      talusSlope: 1.05,
      useMfdFlow: true,
      erosionMask
    });

    const fmgWaterLevels: Record<string, number> = {};
    for (const w of doc.site.water) {
      if (!w.riverPathId) fmgWaterLevels[w.id] = 0;
    }

    doc.environment = {
      features: {},
      hidden: [],
      relief: {
        version: 1,
        source: "fmg",
        seed: hashReliefSeed(settings.seed),
        channelMode: "follow-heightmap",
        shoreMode: Object.keys(fmgWaterLevels).length ? "heightmap-level" : "ease-land",
        ...(Object.keys(fmgWaterLevels).length ? { waterLevels: fmgWaterLevels } : {}),
        parts: [gridToLatticePart(grid)],
        earthworks: []
      }
    };
  } else {
    doc = createVectorDocument(settings.seed, extentMeters);
    doc.context.historicalPeriod = settings.historicalPeriod ?? settings.descriptor?.historicalPeriod ?? "highMedieval";
    plan = settings.fort
      ? fortGroundPlan(settings.seed, landSeed, settings.fort, extentMeters, reliefScale, grid, lowered)
      : buildTerrainArchetypePlan(landSeed, extentMeters, settings.terrainGeneration, reliefScale);

    plan.baseField?.(grid);
    applyHeightmapOps(grid, plan.ops, `${landSeed}:terrain:${plan.archetype}`);
    if (plan.erosion) {
      const erosionMask = plan.buildErosionMask?.(grid);
      applyHeightmapErosion(grid, { ...plan.erosion, ...(erosionMask ? { erosionMask } : {}) });
    }
    plan.postOps?.(grid);

    const hydrology = deriveHeightmapHydrology(grid, {
      standingWater: plan.standingWater,
      river: plan.riverOptions
    });
    for (const r of hydrology.rivers) {
      doc.paths[r.path.id] = r.path;
    }

    doc.site = {
      kind: settings.descriptor ? "fmg" : "synthetic",
      id: settings.descriptor ? `fmg-burg:${settings.descriptor.burg.id}` : `terrain:${settings.seed}`,
      revision: 0,
      transform: settings.descriptor
        ? {
            originMapUnits: [...settings.descriptor.frame.originMapUnits],
            metersPerMapUnit: settings.descriptor.frame.metersPerMapUnit,
            localAxes: "east-north"
          }
        : { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
      center: [0, 0],
      domain: [],
      water: hydrology.waterBodies.map(w => ({ id: w.id, polygons: w.polygons })),
      fixedPaths: [],
      crossings: [],
      ...(settings.descriptor ? { descriptor: structuredClone(settings.descriptor) } : {})
    };

    doc.environment = {
      features: {},
      hidden: [],
      relief: {
        version: 1,
        source: "settings",
        seed: hashReliefSeed(settings.seed),
        channelMode: "follow-heightmap",
        shoreMode: "heightmap-level",
        waterLevels: hydrology.waterLevels,
        parts: [hydrology.lattice ?? gridToLatticePart(grid)],
        earthworks: []
      }
    };
  }
  return { doc, grid, ...(plan ? { plan } : {}), ...(exits.length ? { exits } : {}) };
}

/** Lands drawn for a fort before the best site seen is taken as it is (§3). */
const FORT_LAND_DRAWS = 6;
/** How many relief classes lower each stands: country too steep for a cart to climb comes out lower again (§10.2). */
const FORT_LAND_LOWERED = [0, 0, 1, 1, 2, 2];
const FORT_RELIEF_ORDER: FortReliefClass[] = ["hill", "upland", "mountain"];

/** An FMG burg's land with less than this between its low and high ground is flat country. */
const FLAT_LAND_METERS = 14;
const isFlatLand = ({ elevations }: HeightmapGrid) => {
  const sorted = Float32Array.from(elevations).sort();
  return sorted[Math.floor(sorted.length * 0.95)] - sorted[Math.floor(sorted.length * 0.05)] < FLAT_LAND_METERS;
};

/**
 * The castle on the land, or on another drawn in its place where this one has no good site a road reaches (§3); on
 * none of them, on the best site seen, and the generation says so. The land alone where no castle can be built.
 */
function fortOnGround(
  first: TerrainGround,
  fort: FortGroundChoice,
  castle: VectorGenerationSettings,
  redraw: (k: number) => TerrainGround | undefined,
  /** Another land for a hill castle, which is not lowered to a hill: height is what it is built for. */
  redrawRidge: (k: number) => TerrainGround | undefined
): TerrainGround {
  const lowland = first.plan ? fort.landform === "lowland-moated" : isFlatLand(first.grid),
    options = { lowland, population: fort.population ?? 0, exits: first.exits };
  /** A castle in a hollow is the last choice. */
  const worth = (site: NaturalFortSite) => site.score + Math.min(0, site.measures.rank - 0.55);
  // A Japanese castle on a height is a hill castle along its ridge, on the first of the lands that has one for it.
  if (!lowland && first.plan?.reliefClass !== "hill" && isJapaneseCastle(first.doc, castle))
    for (let k = 0; k < FORT_LAND_DRAWS; k++) {
      const ground = k ? redrawRidge(k) : first;
      if (!ground) break;
      const site = siteHillCastle(ground.doc, castle, ground.exits),
        doc = site && buildNaturalFort(ground.doc, castle, site, options);
      if (doc) return { ...ground, doc };
    }
  let best: { ground: TerrainGround; site: NaturalFortSite } | undefined;
  for (let k = 0; k < FORT_LAND_DRAWS; k++) {
    const ground = k ? redraw(k) : first;
    if (!ground) break;
    const site = siteNaturalFort(ground.doc, castle, lowland, {
      exits: ground.exits,
      // An FMG burg has its own land alone.
      redrawn: !!first.plan && k < FORT_LAND_DRAWS / 2
    });
    if (!site) continue;
    if (suitsFort(site, lowland)) {
      const doc = buildNaturalFort(ground.doc, castle, site, options);
      if (doc) return { ...ground, doc };
      continue;
    }
    if (!best || worth(site) > worth(best.site)) best = { ground, site };
  }
  if (best) {
    const doc = buildNaturalFort(best.ground.doc, castle, best.site, { ...options, fallback: "site" });
    if (doc) return { ...best.ground, doc };
  }
  const site = siteNaturalFort(first.doc, castle, lowland, { rough: true, exits: first.exits }),
    doc = site && buildNaturalFort(first.doc, castle, site, { ...options, fallback: "steep-way" });
  return { ...first, doc: doc ?? recordWithoutCastle(first.doc, castle, options.population) };
}

const builtReliefClass = ({ reliefClass }: TerrainArchetypePlan): FortReliefClass =>
  reliefClass === "lowland" ? "hill" : reliefClass;

/** The lowest ground a castle's rise is measured from lies this near it. */
const CASTLE_RISE_REACH_METERS = 400;

/** How far the castle's wall stands, on average, over the lowest ground near it. */
function castleRise(doc: VectorCityDocument): number {
  const { heightAt } = vectorTerrain(doc),
    ring = samplePath(doc.paths[`${CASTLE_FEATURE_ID}:curtain`]).map(s => s.point),
    mean = (read: (p: Point) => number) => ring.reduce((sum, p) => sum + read(p), 0) / ring.length,
    [x, y] = [mean(p => p[0]), mean(p => p[1])],
    half = doc.frame.extentMeters / 2;
  let lowest = Infinity;
  for (let dx = -CASTLE_RISE_REACH_METERS; dx <= CASTLE_RISE_REACH_METERS; dx += 25)
    for (let dy = -CASTLE_RISE_REACH_METERS; dy <= CASTLE_RISE_REACH_METERS; dy += 25)
      if (Math.hypot(dx, dy) <= CASTLE_RISE_REACH_METERS && Math.max(Math.abs(x + dx), Math.abs(y + dy)) <= half)
        lowest = Math.min(lowest, heightAt([x + dx, y + dy]));
  return Math.max(0, Math.round((mean(heightAt) - lowest) * 10) / 10);
}

/**
 * Generates a pure terrain VectorCityDocument (meshless Terrain mode):
 * builds a single-tier heightmap lattice (129x129; a fort's ground 257x257), derives heightmap-aligned rivers/lakes/coast,
 * populates surroundings woodland avoiding water and steep cliffs, and leaves urban/settlement empty.
 */
export function generateVectorTerrain(
  source: VectorCityDocument | undefined,
  settings: VectorTerrainTaskSettings,
  timings?: GenerationTimingObserver
): VectorGenerationResult {
  const timed = generationTiming(timings);
  const extentMeters = Math.max(
    400,
    settings.descriptor?.frame.extentMeters ?? settings.extentMeters ?? DEFAULT_TERRAIN_EXTENT_METERS
  );
  const reliefScale = Math.max(0.2, settings.terrainGeneration?.reliefScale ?? settings.reliefScale ?? 1);
  const archetypeChoice = settings.terrainGeneration?.archetype ?? "auto";
  const isFmgAuto = Boolean(settings.descriptor) && archetypeChoice === "auto";

  const lay = (landSeed: string, lowered = 0) => {
    const laid = layTerrainGround(settings, landSeed, extentMeters, reliefScale, isFmgAuto, lowered),
      requested = source?.context.requestedSettings;
    // A castle takes its style from the region of the plots asked for: its site is looked for in that style.
    if (requested) laid.doc.context.requestedSettings = structuredClone(requested);
    return laid;
  };
  const land = lay(settings.seed);
  let { doc, grid, plan } = land;
  timed("terrain/heightmap-and-hydrology");
  const fort = settings.fort;
  if (fort?.castle) {
    const mountain = resolveFortReliefClass(settings.seed, fort.landform, fort.reliefClass) === "mountain",
      built = fortOnGround(
        land,
        fort,
        fort.castle,
        k => (isFmgAuto ? undefined : lay(`${settings.seed}:land:${k}`, FORT_LAND_LOWERED[k])),
        k => (isFmgAuto ? undefined : lay(`${settings.seed}:ridge:${k}`, mountain && k >= FORT_LAND_DRAWS / 2 ? 1 : 0))
      );
    ({ doc, grid, plan } = built);
    // The land is laid again from the same choices, by a recipe or a new skeleton: the site keeps the descriptor.
    const { descriptor: _descriptor, fort: _fort, ...choices } = settings,
      { castle: _castle, population: _population, ...ground } = fort;
    doc.generation!.ground = structuredClone({ ...choices, fort: ground });
    // An FMG burg's land is the map's, of no landform.
    if (plan && doc.environment?.features[CASTLE_FEATURE_ID])
      doc.context.fortStronghold = {
        reliefClass: builtReliefClass(plan),
        archetype: fort.landform,
        castleRiseMeters: castleRise(doc)
      };
    timed("terrain/castle");
  }

  // What the city was asked for is kept with it, as on every generated source.
  if (source)
    for (const key of ["requestedSettings", "frameScale", "frameLimit"] as const)
      if (source.context[key] !== undefined)
        Object.assign(doc.context, { [key]: structuredClone(source.context[key]) });
  const rangeStats = classifyReliefRange(grid.elevations);
  const riverCount = Object.values(doc.paths).filter(p => p.role === "river").length;
  const standingWater = (doc.site?.water ?? []).filter(w => !w.riverPathId);
  const hasCoast = isFmgAuto
    ? settings.descriptor?.waterbody?.kind === "ocean"
    : plan?.waterPreset === "coast" || plan?.archetype === "coastal-pass" || plan?.archetype === "coastal-headland";
  const lakeCount = isFmgAuto
    ? settings.descriptor?.waterbody?.kind === "lake"
      ? Math.max(1, standingWater.length)
      : 0
    : standingWater.filter(w => w.id.includes("lake")).length;

  doc.context.terrainSummary = {
    archetype:
      isFmgAuto && settings.descriptor
        ? classifyFmgTerrainArchetype(settings.descriptor, rangeStats.reliefClass)
        : plan!.archetype,
    reliefClass: isFmgAuto ? rangeStats.reliefClass : plan!.reliefClass,
    minElevationMeters: rangeStats.minMeters,
    maxElevationMeters: rangeStats.maxMeters,
    riverCount,
    lakeCount,
    hasCoast: Boolean(hasCoast)
  };

  applyTerrainWoodland(doc, grid, settings.seed, settings.forestSettings, timed);
  timed("terrain/woodland");

  doc.revision++;
  if (doc.generation) doc.generation.inputRevision = doc.revision;
  assertVectorDocument(doc);
  timed("terrain/validation");

  return { document: doc, stages: [] };
}
