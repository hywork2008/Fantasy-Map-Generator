import RBush from "rbush";
import { FORTIFICATION_TREE_CLEAR_ZONE } from "@/city-editor/generators/parkFabric";
import { castleApproachExclusion } from "@/city-editor/generators/vector/generation/castleApproach";
import { regionContains } from "@/city-editor/generators/vector/geometry/regions";
import { distanceToSegment } from "@/city-editor/generators/vector/geometry/rings";
import { type PathSample, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorSteepGround } from "@/city-editor/generators/vector/terrain/steepGround";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import { growthHash } from "@/utils/urbanMorphology";
import { BLOCK_GROUND_PALETTES, resolveBlockGroundBiome } from "./blockTextures";
import { castleGrass } from "./castleGrass";
import { FURLONG_ROLES } from "./groundUseSurfaces";
import type { VectorRenderSurface } from "./renderDataTypes";
import { type TownFlora, townTree } from "./townFlora";

/** One tree at most in each square of this side, in metres. */
const SQUARE_METERS = 6.5;
/** Width of the thickets and glades the trees gather in, in metres. */
const THICKET_METERS = 42;
/** The most scattered trees of one town, and the most of its groves; above it each is as likely to be left out. */
const MOST_TREES = { scattered: 2400, grove: 9000 };
const LEAST_RADIUS_METERS = 1.4;

/** Share of the squares that hold a tree in the middle of a thicket, by what the ground is. Hypotheses. */
const DENSITY = {
  "ground-earth-weeds": 0.95,
  "ground-packed-earth": 0.82,
  "ground-cobble": 0.7,
  "ground-concrete": 0.2,
  /** Nobody's ground near the town: a closed wood (`vectorGroves`). */
  grove: 1,
  wild: 0.4,
  pasture: 0.08,
  meadow: 0.07,
  /** What the strips leave of the arable: corners, baulks and headlands. */
  arable: 0.24,
  paddy: 0.09,
  /** Outside the blocks, with no use of its own. */
  open: 0.26
} as const;
type Ground = keyof typeof DENSITY;
const DENSEST_OUTSIDE = DENSITY.wild;
/** Crowns of scattered trees and of a grove's, in metres: the least, and how much wider the widest are. */
/** Whom the trees that stand close belong to. */
export const GROVE_OWNER = "town-grove";
type Stand = keyof typeof MOST_TREES;
/** How deep in a thicket (0..1) a vacant block's trees close up. */
const OVERGROWN = 0.35;
/** How near two trunks stand, over their crowns' radii: in a grove the crowns close. */
const APART = { scattered: 0.8, grove: 0.56 };
const OWNERS = { scattered: "town-trees", grove: GROVE_OWNER };
const CROWNS = { scattered: [1.8, 2.6], grove: [3.1, 2.3] } as const;
/** Share of that density left between the thickets, in the blocks and outside them. */
const STRAY_SHARE = { block: 0.42, outside: 0.15 };

/** How far a trunk keeps from a thing, and how far a crown does: below zero it may reach over it. */
interface Room {
  trunk: number;
  crown: number;
}
const ROOM = {
  wall: { trunk: FORTIFICATION_TREE_CLEAR_ZONE, crown: 1 },
  building: { trunk: 1.9, crown: 0.2 },
  /** Under the deeper eaves of a Japanese roof. */
  eaves: { trunk: 3, crown: 1.4 },
  road: { trunk: 1.5, crown: -1.2 },
  water: { trunk: 3.5, crown: 0.5 },
  crop: { trunk: 1.6, crown: -0.6 },
  yard: { trunk: 1.2, crown: -0.8 },
  site: { trunk: 1.5, crown: 0 }
} as const satisfies Record<string, Room>;
const WIDEST_ROOM = Math.max(...Object.values(ROOM).map(r => r.trunk));
const WIDEST_CROWN = 5.4;

const CROPS: ReadonlySet<string> = new Set(Object.values(FURLONG_ROLES));
/** What keeps trees off a surface; nothing of the ground they stand on. */
function roomOf({ kind, featureKind, pieceRole = "", heightMeters }: VectorRenderSurface): Room | undefined {
  if (pieceRole === "town-ditch" || pieceRole === "harbor-water") return ROOM.water;
  if (CROPS.has(pieceRole)) return ROOM.crop;
  if (kind === "region" || kind === "block" || pieceRole.startsWith("land-use-")) return undefined;
  if (kind === "wall" || featureKind === "castle" || featureKind === "defense") return ROOM.wall;
  if (kind === "building") return ROOM.building;
  if (kind === "river") return ROOM.water;
  if (kind !== "feature") return ROOM.road;
  if (featureKind === "burgage") return ROOM.yard;
  return heightMeters > 0 ? ROOM.building : ROOM.site;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
const boxOf = (ring: readonly Point[]): Box => {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of ring) {
    if (x < box.minX) box.minX = x;
    if (x > box.maxX) box.maxX = x;
    if (y < box.minY) box.minY = y;
    if (y > box.maxY) box.maxY = y;
  }
  return box;
};
const around = ([x, y]: Point, d: number): Box => ({ minX: x - d, minY: y - d, maxX: x + d, maxY: y + d });

interface Edge extends Box {
  a: Point;
  b: Point;
}
interface IndexedPolygon<T> extends Box {
  value: T;
  polygon: VectorPolygon;
  /** Made when a point first comes near: most polygons of a town are never asked about. */
  contains?: (p: Point) => boolean;
  edges?: RBush<Edge>;
}
const edgesOf = ({ outer, holes }: VectorPolygon): Edge[] =>
  [outer, ...holes].flatMap(ring =>
    ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return {
        minX: Math.min(a[0], b[0]),
        minY: Math.min(a[1], b[1]),
        maxX: Math.max(a[0], b[0]),
        maxY: Math.max(a[1], b[1]),
        a,
        b
      };
    })
  );

/** Polygons by what each stands for, sorted for asking what lies under a point or round it. */
class PolygonIndex<T> {
  private readonly tree = new RBush<IndexedPolygon<T>>();
  private readonly box: Box;
  constructor(entries: readonly (readonly [T, readonly VectorPolygon[]])[]) {
    this.tree.load(
      entries.flatMap(([value, polygons]) =>
        polygons.flatMap(polygon => (polygon.outer.length < 3 ? [] : [{ ...boxOf(polygon.outer), value, polygon }]))
      )
    );
    this.box = boxOf(
      this.tree.all().flatMap(({ minX, minY, maxX, maxY }): Point[] => [
        [minX, minY],
        [maxX, maxY]
      ])
    );
  }
  at(p: Point): T | undefined {
    return this.near(p, 0).find(item => this.holds(item, p))?.value;
  }
  /** Whether a point lies in the box round them all. */
  covers([x, y]: Point): boolean {
    const { minX, minY, maxX, maxY } = this.box;
    return x >= minX && x <= maxX && y >= minY && y <= maxY;
  }
  near(p: Point, d: number): IndexedPolygon<T>[] {
    return this.tree.search(around(p, d));
  }
  holds(item: IndexedPolygon<T>, p: Point): boolean {
    if (p[0] < item.minX || p[0] > item.maxX || p[1] < item.minY || p[1] > item.maxY) return false;
    item.contains ??= regionContains(item.polygon);
    return item.contains(p);
  }
  edgesNear(item: IndexedPolygon<T>, p: Point, d: number): Edge[] {
    item.edges ??= new RBush<Edge>().load(edgesOf(item.polygon));
    return item.edges.search(around(p, d));
  }
}

/** The widest crown that fits at a point, or none where no trunk may stand. */
function roomFinder(entries: readonly (readonly [Room, readonly VectorPolygon[]])[]): (p: Point) => number {
  const index = new PolygonIndex(entries);
  return p => {
    const close = index.near(p, WIDEST_ROOM);
    if (close.some(item => index.holds(item, p))) return 0;
    let widest = WIDEST_CROWN;
    for (const item of close) {
      const { trunk, crown } = item.value;
      for (const { a, b } of index.edgesNear(item, p, Math.max(trunk, WIDEST_CROWN + crown))) {
        const gap = distanceToSegment(p, a, b);
        if (gap < trunk) return 0;
        widest = Math.min(widest, gap - crown);
      }
    }
    return widest;
  };
}

/** Draws that depend on the seed and a square alone, so a change of the town moves no other tree. */
function squareDraws(seed: string): (x: number, y: number, draw: number) => number {
  const salt = Number.parseInt(growthHash(`${seed}:open-ground`), 16) | 0;
  return (x, y, draw) => {
    let n = salt ^ Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ Math.imul(draw + 1, 0x6c8e9cf5);
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
  };
}

const ease = (t: number) => t * t * (3 - 2 * t);
/** How deep in a thicket a point lies, 0 to 1: draws on a wide grid, blended between its corners. */
function thickets(draw: ReturnType<typeof squareDraws>): (x: number, y: number) => number {
  const corners = new Map<number, number>(),
    at = (gx: number, gy: number) => {
      const key = gx * 65536 + gy;
      let value = corners.get(key);
      if (value === undefined) {
        value = draw(gx, gy, 9);
        corners.set(key, value);
      }
      return value;
    };
  return (x, y) => {
    const gx = Math.floor(x / THICKET_METERS),
      gy = Math.floor(y / THICKET_METERS),
      u = ease(x / THICKET_METERS - gx),
      v = ease(y / THICKET_METERS - gy),
      value =
        (at(gx, gy) * (1 - u) + at(gx + 1, gy) * u) * (1 - v) + (at(gx, gy + 1) * (1 - u) + at(gx + 1, gy + 1) * u) * v;
    return Math.max(0, Math.min(1, (value - 0.3) / 0.3));
  };
}

/** The roads lined with trees from the maritime era on: how wide they are, and how far apart the trees stand. */
const AVENUE_WIDTH_METERS = 4.5;
const AVENUE_STEP_METERS = 18;
const AVENUE_GAPS = 0.12;

/** Places along both sides of the wide roads. */
function avenuePlaces(paths: readonly VectorPath[]): { point: Point; radius: number }[] {
  return paths.flatMap(path => {
    const { leftMeters, rightMeters } = path.width,
      width = leftMeters + rightMeters;
    if (path.role !== "road" || width < AVENUE_WIDTH_METERS) return [];
    let samples: PathSample[];
    try {
      samples = samplePath(path);
    } catch {
      return [];
    }
    const places: { point: Point; radius: number }[] = [],
      end = (samples.at(-1)?.distance ?? 0) - AVENUE_STEP_METERS * 0.3;
    let i = 0;
    for (let at = AVENUE_STEP_METERS / 2; at < end; at += AVENUE_STEP_METERS) {
      while (i < samples.length - 2 && samples[i + 1].distance < at) i++;
      const [a, b] = [samples[i], samples[i + 1]],
        length = Math.hypot(b.point[0] - a.point[0], b.point[1] - a.point[1]);
      if (length < 1e-4) continue;
      const t = (at - a.distance) / (b.distance - a.distance || 1),
        [ux, uy] = [(b.point[0] - a.point[0]) / length, (b.point[1] - a.point[1]) / length],
        radius = 2.4;
      for (const side of [-1, 1]) {
        const off = side * (width / 2 + radius);
        places.push({
          point: [
            a.point[0] + (b.point[0] - a.point[0]) * t - uy * off,
            a.point[1] + (b.point[1] - a.point[1]) * t + ux * off
          ],
          radius
        });
      }
    }
    return places;
  });
}

/**
 * The trees on the ground nobody has built on, in the town and round it (docs/plan/ce-meshless-town-trees.md §4.2):
 * vacant blocks and plots, the backs of blocks, verges, and the waste, pasture and field corners outside. Derived from
 * the finished drawing, never saved: a building raised there takes the place of its trees. The ground before the walls
 * stays open.
 */
export function openGroundTrees({
  doc,
  surfaces,
  paths,
  flora,
  standing,
  frame: { center, extent }
}: {
  doc: VectorCityDocument;
  surfaces: readonly VectorRenderSurface[];
  paths: readonly VectorPath[];
  flora: TownFlora;
  /** The trees planted already. */
  standing: readonly VectorLandscapeTree[];
  frame: { center: Point; extent: number };
}): VectorLandscapeTree[] {
  const draw = squareDraws(doc.recipe.seed),
    thicket = thickets(draw),
    japanese = plotRegionOf(doc.urban?.settings.plotFabric) === "japan",
    zones = doc.environment?.landUse?.zones ?? [],
    blocks = new PolygonIndex<Ground>(
      surfaces.flatMap(s =>
        s.kind === "block" ? [[(s.pieceRole as Ground) in DENSITY ? (s.pieceRole as Ground) : "open", s.polygons]] : []
      )
    ),
    uses = new PolygonIndex<Ground>(
      zones.flatMap(({ kind, regions }) => (kind in DENSITY ? [[kind as Ground, regions] as const] : []))
    ),
    groves = new PolygonIndex<true>(zones.flatMap(z => (z.kind === "grove" ? [[true, z.regions] as const] : []))),
    solid = (rings: readonly (readonly Point[])[]) => rings.map(outer => ({ outer: [...outer], holes: [] })),
    roomAt = roomFinder([
      ...surfaces.flatMap(s => {
        const own = roomOf(s),
          room = japanese && own === ROOM.building ? ROOM.eaves : own;
        return room ? [[room, s.polygons] as const] : [];
      }),
      ...zones.flatMap(({ kind, regions }) =>
        kind === "clearance" || kind === "trodden" ? [[ROOM.site, regions] as const] : []
      ),
      [ROOM.site, [...castleApproachExclusion(doc), ...castleGrass(doc)]],
      [ROOM.site, vectorSteepGround(doc)],
      [
        ROOM.yard,
        solid(Object.values(doc.placements).flatMap(p => (p.building?.kind === "facility" ? [p.site.outer] : [])))
      ]
    ]),
    density = BLOCK_GROUND_PALETTES[resolveBlockGroundBiome(doc)].tree.density,
    half = extent / 2 - 2,
    inFrame = ([x, y]: Point) => Math.abs(x - center[0]) < half && Math.abs(y - center[1]) < half,
    near = new RBush<Box & { point: Point; radius: number }>();
  near.load(standing.map(t => ({ ...around(t.point, 0), point: t.point, radius: t.radiusMeters })));
  const clear = (point: Point, radius: number, stand: Stand) =>
      !near
        .search(around(point, radius + WIDEST_CROWN))
        .some(t => Math.hypot(t.point[0] - point[0], t.point[1] - point[1]) < (t.radius + radius) * APART[stand]),
    grown = { scattered: [], grove: [] } as Record<Stand, { tree: VectorLandscapeTree; rank: number }[]>,
    plant = (id: string, point: Point, radius: number, turn: number, rank: number, stand: Stand = "scattered") => {
      const species = clear(point, radius, stand) && flora.open(point);
      if (!species) return;
      near.insert({ ...around(point, 0), point, radius });
      grown[stand].push({ tree: townTree(id, OWNERS[stand], point, radius, species, turn), rank });
    };
  if (historicalPeriodIndex(doc.context.historicalPeriod) >= historicalPeriodIndex("maritimeEra"))
    avenuePlaces(paths).forEach(({ point, radius }, i) => {
      if (draw(i, -1, 20) < AVENUE_GAPS || draw(i, -1, 21) > density) return;
      if (inFrame(point) && blocks.at(point) && roomAt(point) >= radius * 0.8)
        plant(`town-tree:avenue:${i}`, point, radius, draw(i, -1, 22), 0);
    });
  const first = ([x, y]: Point) => [Math.ceil((x - half) / SQUARE_METERS), Math.ceil((y - half) / SQUARE_METERS)],
    [fromX, fromY] = first(center),
    squares = Math.floor((half * 2) / SQUARE_METERS);
  for (let gx = fromX; gx < fromX + squares; gx++)
    for (let gy = fromY; gy < fromY + squares; gy++) {
      const roll = draw(gx, gy, 2) / density;
      if (roll > DENSITY.grove) continue;
      const point: Point = [(gx + draw(gx, gy, 0)) * SQUARE_METERS, (gy + draw(gx, gy, 1)) * SQUARE_METERS],
        depth = thicket(point[0], point[1]),
        inBlock = STRAY_SHARE.block + (1 - STRAY_SHARE.block) * depth;
      if (!inFrame(point)) continue;
      const most = STRAY_SHARE.outside + (1 - STRAY_SHARE.outside) * depth,
        sparse = roll > DENSEST_OUTSIDE * most;
      // Out in the fields most squares are settled without a look at the blocks.
      let stand: Stand = groves.covers(point) && groves.at(point) ? "grove" : "scattered";
      if (stand === "scattered") {
        if (sparse && !blocks.covers(point)) continue;
        const block = blocks.at(point);
        if (block ? roll > DENSITY[block] * inBlock : sparse) continue;
        // A vacant block gone wild is a grove of the town's own where its thickets are deep.
        if (block === "ground-earth-weeds" && depth > OVERGROWN) stand = "grove";
        if (!block && roll > DENSITY[uses.at(point) ?? "open"] * most) continue;
      }
      const room = roomAt(point),
        // Few old trees among many young ones.
        [least, wider] = CROWNS[stand],
        radius = Math.min(room, least + draw(gx, gy, 3) ** 1.6 * wider);
      if (radius >= LEAST_RADIUS_METERS)
        plant(`town-tree:${gx},${gy}`, point, radius, draw(gx, gy, 4), draw(gx, gy, 5), stand);
      if (stand === "scattered") continue;
      // A second tree to the square, younger, where the first leaves room.
      const beside: Point = [(gx + draw(gx, gy, 10)) * SQUARE_METERS, (gy + draw(gx, gy, 11)) * SQUARE_METERS];
      if (!inFrame(beside) || !(groves.at(beside) || blocks.at(beside) === "ground-earth-weeds")) continue;
      const young = Math.min(roomAt(beside), least + (draw(gx, gy, 12) * wider) / 2);
      if (young >= LEAST_RADIUS_METERS)
        plant(`town-tree:${gx},${gy}:b`, beside, young, draw(gx, gy, 13), draw(gx, gy, 14), stand);
    }
  return (["scattered", "grove"] as const).flatMap(stand => {
    const kept = MOST_TREES[stand] / grown[stand].length;
    return grown[stand].flatMap(({ tree, rank }) => (rank <= kept ? [tree] : []));
  });
}
