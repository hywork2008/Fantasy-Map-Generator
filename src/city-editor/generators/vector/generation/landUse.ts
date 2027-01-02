import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { townSiteLand } from "@/city-editor/generators/vector/generation/villageMoatLand";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import {
  offsetSimpleRing,
  regionArea,
  regionBoolean,
  regionProbe,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater, vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorLandUse } from "@/city-editor/generators/vector/landUse";
import { bandBeside, sogamaeStretches } from "@/city-editor/generators/vector/sogamaeGround";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type {
  VectorFurlong,
  VectorLandUse,
  VectorLandUseClass,
  VectorLandUseKind
} from "@/city-editor/types/vector/landUse";
import { STANDARD_BIOME_KEYS, type StandardBiomeKey } from "@/types/biome";
import { castleWithin } from "./castleRings";
import {
  countrysideTown,
  mendedPieces,
  roadCorridors,
  sitesBeyondTown,
  unpinched,
  vectorCountryside,
  vectorLandscapeClimate,
  vectorTreesGrow
} from "./forest";
import { vectorFurlongs, vectorJapaneseFields } from "./furlongs";
import { gallowsWaste } from "./gallowsWaste";
import { resolveLandCover } from "./landCover";
import { createLandGrid, type LandGrid } from "./landGrid";
import { vectorReachableLand } from "./reachability";
import { ARABLE_MAX_SLOPE, type GroundSlope, PASTURE_MAX_SLOPE, steepGround, vectorGroundSlope } from "./steepLand";
import { isNaturalRiverPath } from "./townMoat";
import { troddenWallGround, wallClearanceBand } from "./wallGround";
import { fieldCopses, planWoods } from "./woodland";

/** Pieces smaller than this are slivers between the zones, left to the wild ground. */
const MIN_ZONE_M2 = 400;
/** Sides of the discs whose union draws a reach round the town, the roads and the rivers. */
const DISC_SIDES = 20;

/**
 * How far each use reaches, in metres: from the town's land (`town`), from its roads (`road`) and from its rivers
 * (`river`, irrigated plots in a dry land; `meadow`, hay meadow on the flood plain). `pasture` reaches from the town;
 * Infinity grazes all the open land. The rest is wild: woodland where trees grow, heath, marsh or barren ground.
 * Hypotheses for a pre-modern town of walking distance (a furlong is about 200 m), not agronomic constants.
 */
export const LAND_USE_REACH: Record<
  VectorLandUseClass,
  { town: number; road: number; river: number; meadow: number; meadowTown: number; pasture: number }
> = {
  temperate: { town: 420, road: 260, river: 0, meadow: 45, meadowTown: 0, pasture: 650 },
  boreal: { town: 160, road: 90, river: 0, meadow: 30, meadowTown: 0, pasture: 240 },
  steppe: { town: 90, road: 0, river: 110, meadow: 0, meadowTown: 0, pasture: Number.POSITIVE_INFINITY },
  desert: { town: 60, road: 0, river: 70, meadow: 0, meadowTown: 0, pasture: 0 },
  wetland: { town: 110, road: 60, river: 0, meadow: 200, meadowTown: 450, pasture: 0 },
  moor: { town: 140, road: 80, river: 0, meadow: 30, meadowTown: 0, pasture: 700 },
  cold: { town: 0, road: 0, river: 0, meadow: 0, meadowTown: 0, pasture: 220 }
};

/** Every standard biome names its farming, so adding a biome means choosing one. */
export const LAND_USE_CLASS: Record<StandardBiomeKey, VectorLandUseClass> = {
  marine: "temperate",
  hotDesert: "desert",
  coldDesert: "desert",
  savanna: "steppe",
  grassland: "temperate",
  tropicalSeasonalForest: "temperate",
  temperateDeciduousForest: "temperate",
  tropicalRainforest: "boreal",
  temperateRainforest: "temperate",
  taiga: "boreal",
  tundra: "cold",
  glacier: "cold",
  wetland: "wetland",
  centralEuropeanGreatForest: "temperate",
  mediterraneanWoodlandScrub: "temperate",
  temperateConiferousForest: "temperate",
  montaneForest: "boreal",
  alpineTundra: "cold",
  mangrove: "wetland",
  xericShrubland: "steppe",
  cloudForest: "boreal",
  heathMoorland: "moor",
  floodedForest: "wetland",
  coldSteppe: "steppe",
  tropicalDryForest: "steppe",
  borealPeatland: "wetland",
  volcanicBarrens: "desert",
  lavaField: "desert",
  volcanicSoil: "temperate"
};

/** The town's farming by the FMG burg's biome (its key, else the climate's), temperate when unknown. */
export function vectorLandUseClass(doc: VectorCityDocument): VectorLandUseClass {
  const climate = vectorLandscapeClimate(doc);
  for (const key of [climate.biome?.key, climate.climateBiomeKey]) {
    const known = STANDARD_BIOME_KEYS.find(k => k.toLowerCase() === key?.toLowerCase());
    if (known) return LAND_USE_CLASS[known];
  }
  return "temperate";
}

const disc = (c: Point, r: number): VectorPolygon => ({
  outer: Array.from({ length: DISC_SIDES }, (_, i): Point => {
    const a = (i / DISC_SIDES) * Math.PI * 2;
    return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r];
  }),
  holes: []
});

/** Points along a line `step` apart (and its last point). */
function along(line: Point[], step: number, closed = false): Point[] {
  const pts = closed ? [...line, line[0]] : line;
  if (!pts.length) return [];
  const out: Point[] = [pts[0]];
  let left = step;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let at = 0;
    while (l - at >= left) {
      at += left;
      out.push([a[0] + ((b[0] - a[0]) * at) / l, a[1] + ((b[1] - a[1]) * at) / l]);
      left = step;
    }
    left -= l - at;
  }
  if (!closed && pts.length > 1) out.push(pts.at(-1)!);
  return out;
}

/** The bounding box of regions: [minX, minY, maxX, maxY]. */
type Box = [number, number, number, number];
function boxOf(regions: VectorPolygon[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of regions)
    for (const [x, y] of r.outer) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
  return box;
}

/**
 * Ground within `r` of the lines: discs every `r/2`, whose union bulges a little between them like a hedge line. Only
 * discs reaching into `within` are made: an FMG river or road runs on for kilometres past the frame, and its discs
 * there, which the land use never keeps, overran the polygon kernel's budget (`region-budget`,
 * docs/analytics/ce-meshless-fmg-20261205.md A).
 */
function reach(
  lines: { points: Point[]; closed?: boolean }[],
  r: number,
  within: Box,
  base: VectorPolygon[] = [],
  /** One disc to a step's square: a village's land is hundreds of pieces side by side, whose discs all but coincide. */
  thinned = false
): VectorPolygon[] {
  if (r <= 0) return [];
  const step = Math.max(8, r / 2),
    near = ([x, y]: Point) => x >= within[0] - r && y >= within[1] - r && x <= within[2] + r && y <= within[3] + r,
    taken = new Set<string>(),
    fresh = ([x, y]: Point) => {
      const key = `${Math.floor(x / step)},${Math.floor(y / step)}`;
      if (!thinned) return true;
      if (taken.has(key)) return false;
      taken.add(key);
      return true;
    },
    discs = lines.flatMap(l =>
      along(l.points, step, l.closed)
        .filter(p => near(p) && fresh(p))
        .map(p => disc(p, r))
    );
  return discs.length || base.length ? regionBoolean([...base, ...discs], [], "union") : [];
}

/** Boolean operations can leave a vertex a few micrometres past the frame's edge; the saved zones keep within it. */
const inFrame = (regions: VectorPolygon[], half: number): VectorPolygon[] => {
  const clamp = (p: Point): Point => [Math.max(-half, Math.min(half, p[0])), Math.max(-half, Math.min(half, p[1]))];
  return regions.map(r => ({ outer: r.outer.map(clamp), holes: r.holes.map(h => h.map(clamp)) }));
};

const clean = (regions: VectorPolygon[], split: (region: VectorPolygon) => VectorPolygon[]) =>
  regions
    .flatMap(split)
    .filter(
      r => regionArea(r) >= MIN_ZONE_M2 && simpleContour(r.outer, true) && r.holes.every(h => simpleContour(h, true))
    );

/** The town centre a carter starts from: the outer wall's centre, else the largest piece of the town's land. */
function townCentre(doc: VectorCityDocument): Point {
  const wall = townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner"));
  if (wall) return polygonCentroid(samplePath(wall).map(s => s.point));
  const land = doc.site!.domain.reduce((a, b) => (regionArea(b) > regionArea(a) ? b : a));
  return polygonCentroid(land.outer);
}

/** Share of a Japanese town's or village's fields that is dry, after `fieldCropping` of the `japanSengoku` economy: 38%
 * where it is warm, 48% where it is cold (docs/plan/ce-meshless-japanese-plot-patterns.md §6.2). */
const JP_DRY_SHARE = { warm: 0.38, cold: 0.48 };
/** Halvings that find how far the dry fields reach, to a few metres. */
const DRY_REACH_STEPS = 6;
/** The dry fields reach at least this far from the houses, in metres. */
const LEAST_DRY_REACH = 30;

/** Pieces of the ground before the walls smaller than this are left out. */
const MIN_WALL_GROUND_M2 = 4;
/** A piece of the town's land beyond its wall larger than this is a suburb. */
const MAX_TOWN_STRIP_M2 = 1500;

/**
 * The ground kept open before the walls: grass (`clearance`), and earth trodden bare (`trodden`) at the walls' feet,
 * before the gates and round the works that stand on it. A castle's walls have no more bare earth than the town's.
 */
function splitWallGround(
  doc: VectorCityDocument,
  townLand: VectorPolygon[],
  /** What no other use has claimed: its slivers along the open ground are given back as `slivers`. */
  left: VectorPolygon[]
): Record<"clearance" | "trodden" | "slivers", VectorPolygon[]> {
  const band = wallClearanceBand(doc);
  if (!band.length) return { clearance: [], trodden: [], slivers: [] };
  const half = doc.frame.extentMeters / 2,
    simple = (regions: VectorPolygon[]) =>
      regions
        .flatMap(unpinched)
        .filter(
          r =>
            regionArea(r) >= MIN_WALL_GROUND_M2 &&
            simpleContour(r.outer, true) &&
            r.holes.every(h => simpleContour(h, true))
        );
  const frame: VectorPolygon = {
      outer: [
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half]
      ],
      holes: []
    },
    wall = townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner"));
  try {
    const town = countrysideTown(doc, townLand),
      framed = regionBoolean(band, [frame], "intersection"),
      kept = [...allVectorWater(doc), ...roadCorridors(doc)],
      open = regionBoolean(framed, [...town, ...kept], "difference"),
      castles = Object.values(doc.environment?.features ?? {}).filter(f => f.kind === "castle"),
      precincts = castles.map(f => f.boundary),
      // Of a castle only what its walls hold is no grass: the wider ground reserved for it is open like the rest.
      features = featureReservations(doc).filter(f => !precincts.includes(f)),
      bare = [
        ...troddenWallGround(doc),
        ...features,
        ...castles.map(castleWithin),
        ...sitesBeyondTown(doc, town).filter(site => !precincts.includes(site))
      ],
      // The strips by a water gate belong to the town's land, but lie bare beyond its wall too, as a castle's ground lies
      // in grass there.
      inTown = wall ? [{ outer: samplePath(wall).map(s => s.point), holes: [] }, ...kept] : [],
      strips = wall
        ? regionBoolean(
            doc.site!.domain.filter(r => pointInPolygon(townCentre(doc), r.outer)),
            inTown,
            "difference"
          ).filter(r => regionArea(r) < MAX_TOWN_STRIP_M2)
        : [],
      beyondWall = (regions: VectorPolygon[]) =>
        wall && regions.length
          ? regionBoolean(regionBoolean(framed, regions, "intersection"), inTown, "difference")
          : [],
      castleGrass = regionBoolean(beyondWall(precincts), bare, "difference"),
      margins = regionBoolean(beyondWall([...features, ...precincts, ...strips]), castleGrass, "difference"),
      openGrass = regionBoolean(open, bare, "difference"),
      grass = castleGrass.length ? regionBoolean([...openGrass, ...castleGrass], [], "union") : openGrass,
      beside = grass.map(regionProbe),
      slivers = left.filter(r => {
        if (regionArea(r) >= MIN_ZONE_M2) return false;
        const [x0, y0, x1, y1] = boxOf([r]);
        return beside.some(probe => probe.nearBox(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1));
      });
    return {
      clearance: simple(grass),
      slivers: simple(slivers),
      trodden: simple(regionBoolean([...regionBoolean(open, bare, "intersection"), ...margins], [], "union"))
    };
  } catch {
    // As for the countryside, the kernel can fail on many small sites; the ground then stays without a use.
    return { clearance: [], trodden: [], slivers: [] };
  }
}

/** A Japanese field keeps this far from a moat or any narrow water: its stony edge, and a path along the ridge (aze). A
 * river's gravel is wider: this share of the river, before the path. */
const WATERSIDE_PATH_METERS = 3;
const GRAVEL = { share: 0.3, mostMeters: 12, pathMeters: 1.5 };

/** The waters and dry moats with the path along them. */
function waterBanks(doc: VectorCityDocument): VectorPolygon[] {
  const beds: { outer: Point[]; gap: number }[] = [
    ...[...vectorWaterSurfaces(doc)].map(([id, { outer }]) => {
      const path = doc.paths[id],
        width = path && isNaturalRiverPath(path) ? path.width.leftMeters + path.width.rightMeters : 0;
      return {
        outer,
        gap: Math.max(WATERSIDE_PATH_METERS, Math.min(GRAVEL.mostMeters, width * GRAVEL.share) + GRAVEL.pathMeters)
      };
    }),
    ...sogamaeStretches(doc)
      .filter(s => s.dry)
      .map(({ line, halfWidth }) => ({ outer: bandBeside(line, -halfWidth, halfWidth), gap: WATERSIDE_PATH_METERS }))
  ];
  return beds.flatMap(({ outer, gap }) => {
    const grown = offsetSimpleRing(outer, gap);
    return grown ? [{ outer: grown, holes: [] }] : [];
  });
}

/** Copses smaller than this, cut by a road or the frame, are none. */
const LEAST_COPSE_M2 = 120;
/** What a copse leaves of a strip, less than this, is headland. */
const LEAST_STRIP_M2 = 30;
/** The slope is read at points this far apart: it is asked for at every square, many times over. */
const SLOPE_STEP_METERS = 30;

/** How steep the ground is, read once for each step of a wide grid. */
function coarseSlope(slope: GroundSlope, extentMeters: number): (p: Point) => number {
  const known = new Map<number, number>(),
    across = Math.ceil(extentMeters / SLOPE_STEP_METERS) + 2;
  return ([x, y]) => {
    const i = Math.round(x / SLOPE_STEP_METERS),
      j = Math.round(y / SLOPE_STEP_METERS),
      key = (j + across) * 4 * across + i + across;
    let steep = known.get(key);
    if (steep === undefined) {
      const s = slope([i * SLOPE_STEP_METERS, j * SLOPE_STEP_METERS]);
      steep = Math.hypot(s.x, s.y);
      known.set(key, steep);
    }
    return steep;
  };
}

/** The furlongs with the copses at their corners taken out of their strips. */
function furlongsRound(furlongs: VectorFurlong[], copses: readonly VectorPolygon[]): VectorFurlong[] {
  const boxes = copses.map(c => boxOf([c])),
    near = (region: VectorPolygon) => {
      const [x0, y0, x1, y1] = boxOf([region]);
      return copses.filter((_, i) => boxes[i][0] < x1 && boxes[i][2] > x0 && boxes[i][1] < y1 && boxes[i][3] > y0);
    },
    cut = (regions: VectorPolygon[], least: number) =>
      regions.flatMap(region => {
        const on = near(region);
        if (!on.length) return [region];
        return regionBoolean([region], on, "difference")
          .flatMap(unpinched)
          .filter(
            r => regionArea(r) >= least && simpleContour(r.outer, true) && r.holes.every(h => simpleContour(h, true))
          );
      });
  return furlongs.flatMap(f => {
    const strips = cut(f.strips, LEAST_STRIP_M2);
    return strips.length ? [{ ...f, outline: cut(f.outline, LEAST_STRIP_M2), strips }] : [];
  });
}

/**
 * The open land beyond the town split by use (pre-acceptance U5b): woods first, where the land is hardest to farm from
 * the town (docs/plan/ce-meshless-woods-and-fields.md), then hay meadow on the river's flood plain, arable round the town
 * and out along its roads (`LAND_USE_REACH`) and pasture on the rest. Ground no cart comes to from the town, through the
 * gates and over the bridges (U5), is not farmed unless the share of farmland was asked for. Where the land bears no
 * woods by itself the farming keeps to its reach and the rest is wild. A fort without a land cover of its own stands
 * among its natural woods.
 */
export function raiseVectorLandUse(
  doc: VectorCityDocument,
  townLand: VectorPolygon[] = [],
  /** `furlongs: false` leaves the arable unstripped. */
  options: { furlongs?: boolean } = {}
): VectorCityDocument {
  if (!doc.site?.domain.length) return doc;
  const landClass = vectorLandUseClass(doc),
    settings = doc.context.requestedSettings,
    isFort =
      (doc.context.settlementGroup === "fort" || doc.generation?.settings.settlement === "fort") &&
      !settings?.landCover &&
      (!!doc.environment?.forest || settings?.forestSettings?.mode !== "surroundings"),
    base = LAND_USE_REACH[landClass],
    // A fort is a military stronghold rather than a farming town: suppress town-centred farmland so wild mountain
    // slopes and forest surround the castle (redesign §4.1).
    r = isFort ? { ...base, town: 0, road: Math.min(base.road, 50), meadowTown: 0, pasture: 0 } : base,
    countryside = vectorCountryside(doc, townLand);
  if (!countryside.length) return doc;
  const split = doc.context.townPlan?.vacant?.length ? mendedPieces : unpinched,
    townAll = [...townSiteLand(doc), ...townLand],
    naturalRivers = Object.values(doc.paths).filter(isNaturalRiverPath),
    cover = resolveLandCover(settings, {
      seed: doc.recipe.seed,
      landClass,
      river: naturalRivers.length > 0
    }),
    // On natural relief the plough keeps off steep ground, and the beasts off the steepest (P8h).
    slope = vectorGroundSlope(doc),
    shared = !isFort && cover.kind === "mixed" && cover.farmland !== undefined,
    natural = !isFort && cover.kind === "natural";
  // Nobody ploughs or plants round the gallows.
  const waste = gallowsWaste(doc, countryside);
  let groves: VectorPolygon[] = [],
    grid: LandGrid | undefined,
    toil: Float64Array | undefined;
  if (shared) {
    const steepness = slope && coarseSlope(slope, doc.frame.extentMeters);
    grid = createLandGrid(doc, countryside, townAll, steepness);
    const squares = grid,
      wet = new Set<number>();
    squares.covered(naturalRivers.map(p => ({ ...pathSurface(p) }))).forEach((on, index) => {
      if (on) wet.add(index);
    });
    const plan = planWoods(
      squares,
      cover,
      (1 - cover.farmland! / 100) * cover.wooded,
      countryside,
      doc.recipe.seed,
      index => wet.has(index),
      steepness
    );
    groves = clean(
      waste.treeless.length && plan.woods.length ? regionBoolean(plan.woods, waste.treeless, "difference") : plan.woods,
      mendedPieces
    );
    toil = plan.toil;
  }
  // Without trees to grow there the woods' ground is the land's own.
  const bare = groves.length && !vectorTreesGrow(doc) ? groves : [],
    reachable = cover.asked && shared ? undefined : vectorReachableLand(doc, townCentre(doc)),
    farmable =
      natural || (shared && cover.farmland === 0)
        ? []
        : reachable
          ? regionBoolean(countryside, reachable, "intersection")
          : countryside,
    open = groves.length && farmable.length ? regionBoolean(farmable, groves, "difference") : farmable,
    // Every reach is kept only where it meets the open land (`claim`).
    box = boxOf(open),
    town = townAll.map(d => ({ points: d.outer, closed: true })),
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({ points: samplePath(p).map(s => s.point) })),
    rivers = naturalRivers.map(p => ({ points: samplePath(p).map(s => s.point) })),
    zones = new Map<VectorLandUseKind, VectorPolygon[]>();
  if (bare.length) groves = [];
  const [unploughed, ungrazed] = slope
      ? steepGround(slope, countryside, [ARABLE_MAX_SLOPE, PASTURE_MAX_SLOPE])
      : [[], []],
    steepFor: Partial<Record<VectorLandUseKind, VectorPolygon[]>> = {
      arable: unploughed,
      paddy: unploughed,
      pasture: ungrazed
    };
  let taken: VectorPolygon[] = [...groves, ...waste.outline];
  if (groves.length) zones.set("grove", groves);
  // Rough grazing where the land is grazed at all, else its own bare ground.
  if (waste.common.length)
    zones.set(!natural && (shared ? cover.farmland! > 0 : base.pasture > 0) ? "pasture" : "wild", waste.common);
  const claim = (kind: VectorLandUseKind, ground: VectorPolygon[]) => {
    if (!ground.length || !open.length) return;
    const steep = steepFor[kind] ?? [],
      kept = regionBoolean(open, ground, "intersection"),
      regions = clean(
        regionBoolean(kept, [...taken, ...steep], "difference").filter(x => x.outer.length >= 3),
        split
      );
    if (!regions.length) return;
    zones.set(kind, [...(zones.get(kind) ?? []), ...regions]);
    taken = regionBoolean([...taken, ...regions], [], "union");
  };
  const japan = plotRegionOf(doc.context.requestedSettings?.plotFabric) === "japan",
    round = (radius: number) => reach(town, radius, box, townAll, japan),
    fields = () => [...(r.town > 0 ? round(r.town) : []), ...reach(roads, r.road, box), ...reach(rivers, r.river, box)];
  if (natural) taken = waste.outline;
  else if (japan) {
    // Dry fields round the houses and paddies beyond them (a hypothesis), with no meadow or pasture. A wet land's
    // meadows are paddies.
    const farmed = shared ? open : [...fields(), ...round(r.meadowTown), ...reach(rivers, r.meadow, box)],
      areaWithin = (ground: VectorPolygon[]) =>
        ground.length
          ? regionBoolean(regionBoolean(open, ground, "intersection"), unploughed, "difference").reduce(
              (n, x) => n + regionArea(x),
              0
            )
          : 0,
      dry = areaWithin(farmed) * JP_DRY_SHARE[landClass === "boreal" || landClass === "cold" ? "cold" : "warm"];
    let near = Math.min(LEAST_DRY_REACH, r.town),
      far = shared ? Math.max(r.town, doc.frame.extentMeters / 2) : r.town;
    for (let i = 0; i < DRY_REACH_STEPS; i++) {
      const mid = (near + far) / 2;
      if (areaWithin(round(mid)) < dry) near = mid;
      else far = mid;
    }
    claim("arable", round(near));
    claim("paddy", farmed);
  } else {
    claim("meadow", reach(rivers, r.meadow, box));
    claim("arable", fields());
    // A wet land mows what it does not plough round the town.
    claim("meadow", round(r.meadowTown));
    claim("pasture", shared || r.pasture === Number.POSITIVE_INFINITY ? open : round(r.pasture));
  }
  const left = regionBoolean(countryside, taken, "difference"),
    wild = clean(left, split);
  if (wild.length) zones.set("wild", [...(zones.get("wild") ?? []), ...wild]);
  const wallGround = splitWallGround(doc, townLand, left);
  for (const kind of ["clearance", "trodden"] as const) if (wallGround[kind].length) zones.set(kind, wallGround[kind]);
  // Corners too steep or too small for a field lie as headland beside it, or as grass where nothing is ploughed.
  const beside = zones.has("arable") ? "arable" : "clearance";
  if (wallGround.slivers.length) zones.set(beside, [...(zones.get(beside) ?? []), ...wallGround.slivers]);
  if (!zones.size) return doc;
  const half = doc.frame.extentMeters / 2;
  for (const [kind, regions] of zones) zones.set(kind, inFrame(regions, half));
  const fieldsOf = (): VectorFurlong[] => (options.furlongs === false ? [] : layFurlongs());
  const roadLines = roads.map(r => r.points),
    banks = japan ? waterBanks(doc) : [],
    /** What the fields leave along the water stays the grass of their zone. */
    tilled = (kind: "arable" | "paddy") => {
      const regions = zones.get(kind) ?? [];
      return regions.length && banks.length ? clean(regionBoolean(regions, banks, "difference"), split) : regions;
    },
    layFurlongs = (): VectorFurlong[] =>
      japan
        ? [
            ...vectorJapaneseFields("dry", tilled("arable"), roadLines, doc.recipe.seed, townCentre(doc), slope),
            ...vectorJapaneseFields("paddy", tilled("paddy"), roadLines, doc.recipe.seed, townCentre(doc), slope)
          ]
        : vectorFurlongs(
            zones.get("arable") ?? [],
            roadLines,
            doc.recipe.seed,
            townCentre(doc),
            // The dry south kept the two-field course (corn and fallow); elsewhere three fields.
            landClass === "steppe" || landClass === "desert" ? 2 : 3,
            slope
          );
  let furlongs = fieldsOf();
  // The copses take the corners between the furlongs once these are laid.
  if (grid && toil && cover.farmland! < 100 && vectorTreesGrow(doc)) {
    const fields = (["arable", "paddy"] as const).flatMap(kind => zones.get(kind) ?? []),
      copses = fieldCopses(grid, toil, furlongs, cover.weights.copses, doc.recipe.seed).filter(
        copse => !regionsOverlap([copse], waste.treeless, 1e-3)
      ),
      placed = copses.length
        ? inFrame(
            regionBoolean(copses, fields, "intersection")
              .flatMap(unpinched)
              .filter(x => regionArea(x) >= LEAST_COPSE_M2 && simpleContour(x.outer, true) && !x.holes.length),
            half
          )
        : [];
    if (placed.length) {
      for (const kind of ["arable", "paddy"] as const) {
        const regions = zones.get(kind);
        if (regions) zones.set(kind, clean(regionBoolean(regions, placed, "difference"), split));
      }
      zones.set("grove", [...(zones.get("grove") ?? []), ...placed]);
      furlongs = furlongsRound(furlongs, placed);
    }
  }
  const landUse: VectorLandUse = {
    version: 1,
    landClass,
    zones: [...zones]
      .filter(([, regions]) => regions.length)
      .map(([kind, regions]) => ({
        kind,
        regions,
        areaM2: regions.reduce((n, x) => n + regionArea(x), 0)
      }))
  };
  if (furlongs.length) landUse.furlongs = furlongs;
  const next: VectorCityDocument = {
    ...doc,
    environment: { features: {}, hidden: [], ...doc.environment, landUse }
  };
  if (!validateVectorLandUse(next).length) return next;
  if (!landUse.furlongs) return doc;
  // Woods and fields without their strips rather than none at all.
  const { furlongs: _strips, ...plain } = landUse,
    unstripped: VectorCityDocument = { ...next, environment: { ...next.environment!, landUse: plain } };
  return validateVectorLandUse(unstripped).length ? doc : unstripped;
}
