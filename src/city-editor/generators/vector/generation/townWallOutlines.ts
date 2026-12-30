import { pointInPolygon } from "@/city-editor/generators/geom";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { bridgeGeometry, distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionContains, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { ringDistance } from "@/city-editor/generators/vector/geometry/rings";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { vectorPortWater } from "@/city-editor/generators/vector/harbor";
import type { WallShape } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { riverBankWall, riverBankWallScale, riverFrontWall } from "./riverBankWall";
import { isDeepRiver, townRivers } from "./riverDefence";
import { roadEndpoints } from "./roadPorts";
import { seaWallLine } from "./seaWallLine";
import { isNaturalRiverPath } from "./townMoat";
import { minRiverCrossingSine, RIVER_WALL_CROSSING_SINE, wallCrossingsFit } from "./wallCrossings";
import { isVectorWallShape, VECTOR_WALL_WIDTH_METERS, vectorBastionCount, vectorUnitWallRing } from "./wallShape";
import { fitWallToGround, vectorWallGround } from "./wallTerrain";

/** How far a port's closed sea wall keeps off the sea: the quayside's land before it (P9g-2). */
const SEA_WALL_QUAYSIDE_METERS = 50;
export const TOWN_WALL_ID = "auto-wall",
  INNER_WALL_ID = "auto-inner-wall";
/** The site-sized box a town wall is drawn in, and what its settings ask of it. */
export interface TownWallFrame {
  center: Point;
  half: number;
  halfY: number;
  /** Size of a wall holding a share of the town (P9h-3), relative to one round the whole site. */
  wallScale: number;
  sides: number | undefined;
  /** Whether the town has standing water on its site, and whether its wall is left open there. */
  seaWater: boolean;
  openCoast: boolean;
  inner: VectorGenerationSettings["innerWall"];
  innerScale: number;
}
export interface WallTurn {
  rotation: number;
  scale: number;
}
/** The outlines a town wall may take, in the order to try them, and the lines and paths they give. */
export interface TownWallOutlines {
  attempts: WallTurn[];
  /** Outlines drawn further in or out, tried only after every other outline failed without a moat too. */
  resized: () => WallTurn[];
  holdsCivic: (path: VectorPath) => boolean;
  wallPath: (source: VectorPath["source"], pathId?: string) => VectorPath;
  ringAt: (rotation: number, scale?: number) => Point[];
  outerRing: (rotation: number, scale?: number) => Point[];
  openLine: (ring: Point[], scale: number) => Point[] | undefined;
  outerSource: (rotation: number, scale?: number) => VectorPath["source"];
  preset: (pathId: string, scale: number) => VectorPath;
}
/** The farthest out a wall is drawn, relative to its first outline. */
const LARGEST_OUTLINE_SCALE = 1.6;
export function townWallFrame(doc: VectorCityDocument, settings: VectorGenerationSettings): TownWallFrame {
  const ring = doc.site!.domain[0].outer,
    minX = Math.min(...ring.map(p => p[0])),
    maxX = Math.max(...ring.map(p => p[0])),
    minY = Math.min(...ring.map(p => p[1])),
    maxY = Math.max(...ring.map(p => p[1]));
  const center: Point = [(minX + maxX) / 2, (minY + maxY) / 2],
    // A single wall holding a share of the town (P9h-3) stands inside the site: the land beyond it, the town's
    // residential outskirts, keeps its blocks (`clipVectorDomainToWall`).
    wallScale = Math.sqrt(settings.wallShare ?? 1),
    half = ((maxX - minX) / 2) * wallScale,
    halfY = ((maxY - minY) / 2) * wallScale,
    shape = settings.wall,
    sides =
      shape === "bastioned"
        ? vectorBastionCount(settings.seed, Math.max(half, halfY), settings.wallSides)
        : settings.wallSides,
    // The sea side of a walled harbour town (P5b-2, the mesh editor's Wall coast): `open` leaves the waterfront
    // unwalled, `opening` keeps the sea wall with one harbour gap; either leaves an open wall line ending at the
    // shore, which has no circuit, so no old-town wall or town moat rides on it.
    seaWater = doc.site!.water.some(w => !w.riverPathId),
    // Water no outline reaches opens nothing: another river's beyond the town would leave a town on a river bank a
    // closed wall across its river and over FMG's bridge.
    reach = Math.max(half, halfY) * LARGEST_OUTLINE_SCALE + SEA_WALL_QUAYSIDE_METERS,
    openCoast =
      (settings.wallCoast === "open" || settings.wallCoast === "opening") &&
      doc.site!.water.some(
        w =>
          !w.riverPathId &&
          (containsRegion(w.polygons, center) || w.polygons.some(g => ringDistance(center, g.outer) < reach))
      ),
    inner = openCoast ? undefined : settings.innerWall,
    // The old town takes `share` of the walled area; outlines scale about the centre.
    innerScale = Math.sqrt(inner?.share ?? 1);
  return { center, half, halfY, wallScale, sides, seaWater, openCoast, inner, innerScale };
}
/** `extended`: roads already continued through the wall, which take no probe of their own. */
export function townWallOutlines(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  frame: TownWallFrame,
  extended: ReadonlySet<string>
): TownWallOutlines {
  const { center, half, halfY, wallScale, sides, seaWater, openCoast, inner, innerScale } = frame,
    id = TOWN_WALL_ID,
    innerId = INNER_WALL_ID,
    shape = settings.wall;
  const attempts: { rotation: number; scale: number }[] = [];
  /** Outlines drawn further in or out, tried only after every other outline failed without a moat too: found only
   * then, as testing them is as costly as testing every turn. */
  let resized: () => { rotation: number; scale: number }[] = () => [];
  // A wall holding a share of the town (P9h-3) takes in the civic centre, as the old-town wall does: it grows from
  // the share's size until it clears the plaza, church and churchyard, at most to the whole town's.
  const wallShareScales =
      wallScale < 1
        ? Array.from({ length: 40 }, (_, i) => 1 + i * 0.04).filter(k => k * wallScale <= 1.0001)
        : undefined,
    civicSites = Object.entries(doc.environment?.features ?? {})
      .filter(([fid]) => fid.startsWith("feature:civic-"))
      .map(([, f]) => f.boundary),
    holdsCivic = (path: VectorPath) => {
      if (!wallShareScales || !civicSites.length) return true;
      const line = samplePath(path).map(q => q.point),
        clear = Math.max(path.width.leftMeters, path.width.rightMeters) + 4;
      return civicSites.every(c => c.outer.every(q => pointInPolygon(q, line) && ringDistance(q, line) > clear));
    };
  const wallPath = (source: VectorPath["source"], pathId = id): VectorPath => ({
    id: pathId,
    revision: 0,
    role: "wall",
    origin: "automatic",
    editPolicy: "editable",
    source,
    width: settings.wallMaterial
      ? {
          leftMeters: VECTOR_WALL_WIDTH_METERS[settings.wallMaterial] / 2,
          rightMeters: VECTOR_WALL_WIDTH_METERS[settings.wallMaterial] / 2,
          stations: []
        }
      : { leftMeters: 1, rightMeters: 1, stations: [] }
  });
  // A port's closed sea wall stands back a quayside's depth, the harbour on the shore before it (P9g-2), as the
  // mesh editor's harbour wards lie outside the wall on the shore cells.
  const seaClearance = settings.port && seaWater && !openCoast && vectorPortWater(doc)() ? SEA_WALL_QUAYSIDE_METERS : 6;
  const { seaRings, clearOfSea, opened } = seaWallLine(doc, settings, center, Math.max(half, halfY), seaClearance);
  // On natural relief the outline keeps off steep slopes at a slant and to the top of a steep fall (§6.5); a
  // bastioned trace is a geometric figure and keeps its form.
  const wallGround =
      shape === "bastioned" ? undefined : vectorWallGround(doc, center, Math.max(half, halfY) * 1.1 + 40),
    siteDomain = doc.site!.domain,
    // The same answers as `containsRegion(siteDomain, p)`, indexed: every turn's fitting asks it at each place it
    // tries (docs/analytics/ce-meshless-fmg-20261205.md D).
    onSite = (() => {
      const probes = siteDomain.map(regionContains);
      return (p: Point) => probes.some(contains => contains(p));
    })();
  // Each turn's line is asked for again by the attempts: it is fitted once.
  const fitted = new Map<string, Point[]>();
  const ringAt = (rotation: number, scale = 1): Point[] => {
    const key = `${rotation}:${scale}`;
    let line = fitted.get(key);
    if (!line) {
      const ring = vectorUnitWallRing(settings.seed, shape as WallShape, sides, rotation).map(
        ([x, y]) => [center[0] + x * half * scale, center[1] + y * halfY * scale] as Point
      );
      line = clearOfSea(wallGround ? fitWallToGround(ring, center, wallGround, onSite) : ring);
      fitted.set(key, line);
    }
    return line.map(p => [p[0], p[1]] as Point);
  };
  // A wall on one bank of a river runs straight down to the bank and leaves the waterfront open (the user's decision
  // 2026-12-05), drawn in so it holds the land its closed outline would. Not for a bastioned trace, an old-town wall
  // or a town moat, which keep their circuit, nor a share of the town.
  const riverWater =
      isVectorWallShape(shape) && shape !== "bastioned" && !openCoast && !inner && !settings.townMoat && wallScale === 1
        ? townRivers(doc)
        : [],
    halfWallWidth = settings.wallMaterial ? VECTOR_WALL_WIDTH_METERS[settings.wallMaterial] / 2 : 1,
    riverScales = new Map<number, number | undefined>();
  /** The scale a wall opened on the river is drawn in by, or undefined when it is not opened. */
  const riverScale = (scale: number) => {
    if (!riverWater.length) return undefined;
    if (!riverScales.has(scale))
      riverScales.set(
        scale,
        riverBankWallScale(k => ringAt(0, scale * k), center, siteDomain, riverWater, halfWallWidth)
      );
    return riverScales.get(scale);
  };
  // Along a river shallow enough to wade the wall is closed on the bank too, where an outline of it fits
  // (docs/plan/ce-meshless-walled-city-medieval-fixes.md D4); by a deep one, or at a river port's quays, the waterfront stays open.
  let closedFront =
    riverWater.length > 0 &&
    !settings.port &&
    !Object.values(doc.paths).some(p => isNaturalRiverPath(p) && isDeepRiver(doc, p));
  const fronts = new Map<string, Point[] | undefined>();
  const riverFront = (rotation: number, scale: number) => {
    if (!closedFront || riverScale(scale) === undefined) return undefined;
    const key = `${rotation}:${scale}`;
    if (!fronts.has(key)) fronts.set(key, riverFrontWall(ringAt(rotation, scale), center, riverWater, halfWallWidth));
    return fronts.get(key)?.map(p => [p[0], p[1]] as Point);
  };
  /** The outline the outer wall follows: on a river bank, drawn in (`riverScale`), and closed along a shallow one. */
  const outerRing = (rotation: number, scale = 1) =>
    riverFront(rotation, scale) ?? ringAt(rotation, scale * (riverScale(scale) ?? 1));
  /** The wall's line on that outline: opened on the sea side, or on the river bank. */
  const openLine = (ring: Point[], scale: number) =>
    openCoast
      ? opened(ring)
      : riverScale(scale) !== undefined && !closedFront
        ? riverBankWall(ring, center, riverWater, halfWallWidth)
        : undefined;
  /** The outer wall's line: the ring, or opened on the sea side or the river bank. */
  const outerSource = (rotation: number, scale = 1) => {
    const ring = outerRing(rotation, scale),
      open = openLine(ring, scale);
    return open ? curveSource(open, "polyline", false) : curveSource(ring, "polyline", true);
  };
  const preset = (pathId: string, scale: number) => {
    const raw = wallPath(
      {
        kind: "preset",
        preset: shape as "rectangle" | "ellipse",
        center,
        widthMeters: half * 2 * scale,
        heightMeters: halfY * 2 * scale,
        bearingDegrees: 90
      },
      pathId
    );
    if (!seaRings.length) return raw;
    const ring = samplePath(raw).map(s => s.point);
    if (ring.length > 1 && distance(ring[0], ring.at(-1)!) < 1e-6) ring.pop();
    const cleared = clearOfSea(ring);
    if (cleared === ring) return raw;
    const open = openCoast && pathId === id ? opened(cleared) : undefined;
    return wallPath(open ? curveSource(open, "polyline", false) : curveSource(cleared, "polyline", true), pathId);
  };
  if (isVectorWallShape(shape)) {
    // A shape is turned (48 steps) until every road and river crosses it at a gate-worthy angle (P4a); the mesh editor
    // squares the wall at rivers instead, which an outline drawn on the site has no cells to do.
    const fixed = Object.values(doc.paths).filter(p => p.role === "road" || p.role === "river"),
      // An approach continued through the wall runs from the road's inner end toward the centre.
      approaches = fixed
        .filter(p => p.role === "road" && !pathIsClosed(p) && !extended.has(p.id))
        .flatMap((road, i): VectorPath[] => {
          const end = roadEndpoints(road)
            .map(a => evaluateAnchor(road, a))
            .sort((a, b) => distance(a, center) - distance(b, center))[0];
          return distance(end, center) > 1
            ? [{ ...road, id: `approach-probe:${i}`, source: curveSource([end, center], "polyline", false) }]
            : [];
        }),
      crossers = [...fixed, ...approaches],
      // The site's own bridges (a synthesized river, an FMG crossing) stand clear of the wall.
      siteDecks = Object.values(doc.connections.bridges).map(b => ({
        outer: bridgeGeometry(doc, b, vectorWaterSurfaces(doc)).deck,
        holes: []
      })),
      steepEnough = (path: VectorPath) => {
        try {
          return wallCrossingsFit(path, crossers, settings) && !regionsOverlap([pathSurface(path)], siteDecks, 1e-5);
        } catch {
          // An outline the polygon operations cannot take is no candidate.
          return false;
        }
      };
    // A wall that cannot clear the site's own bridges at any turn is drawn a little inside the site edge.
    const turns = (wallShareScales ?? [1, 0.94, 0.88]).flatMap(scale =>
        Array.from({ length: 48 }, (_, k) => ({ rotation: (k * Math.PI) / 24, scale }))
      ),
      fitting = () =>
        turns.filter(
          ({ rotation, scale }) =>
            // A turn whose land is too narrow for a front on the bank is no turn of a closed front.
            (!closedFront || riverScale(scale) === undefined || !!riverFront(rotation, scale)) &&
            steepEnough(wallPath(outerSource(rotation, scale))) &&
            (!inner ||
              steepEnough(wallPath(curveSource(ringAt(rotation, innerScale * scale), "polyline", true), innerId)))
        );
    let fits = fitting();
    if (!fits.length && closedFront) {
      closedFront = false;
      fits = fitting();
    }
    // The checks above are geometric; a rotation whose gates still fail validation gives way to the next one.
    // A river that grazes the outline (in and out within one stretch of wall) does so at every turn of a round
    // outline; drawn a little smaller, the wall stands clear of the bend. When falling back past `fits`, prefer
    // outlines that still meet rivers at >= 45°, and otherwise rank by steepest river crossing.
    const naturalRivers = fixed.filter(isNaturalRiverPath);
    const rankFallback = (group: { rotation: number; scale: number }[]) => {
      if (!naturalRivers.length) return group;
      return group
        .map((turn, idx) => {
          let sine = Infinity;
          try {
            sine = minRiverCrossingSine(wallPath(outerSource(turn.rotation, turn.scale)), naturalRivers);
          } catch {
            sine = -1;
          }
          return { turn, idx, sine, steep: sine >= RIVER_WALL_CROSSING_SINE };
        })
        .sort(
          (a, b) => Number(b.steep) - Number(a.steep) || (a.steep ? a.idx - b.idx : b.sine - a.sine || a.idx - b.idx)
        )
        .map(item => item.turn);
    };
    attempts.push(
      ...fits,
      ...rankFallback(turns.filter(t => t.scale === 1 && !fits.includes(t))),
      ...rankFallback(turns.filter(t => t.scale !== 1 && !fits.includes(t)))
    );
    // Last, drawn further in or out: a fixed FMG bridge lying across the wall's band at every size above is left
    // outside the town, or taken inside it. Only outlines clear of every road, river and deck are tried; a moat
    // is dropped before the wall is resized.
    if (!wallShareScales) {
      let found: { rotation: number; scale: number }[] | undefined;
      resized = () =>
        (found ??= [0.8, 0.72, 1.2, 1.45, LARGEST_OUTLINE_SCALE].flatMap(scale =>
          Array.from({ length: 48 }, (_, k) => ({ rotation: (k * Math.PI) / 24, scale })).filter(({ rotation }) =>
            steepEnough(wallPath(outerSource(rotation, scale)))
          )
        ));
    }
  }
  // A preset outline cannot turn; eased in or out a little it meets a river or road that grazes it (a meandering
  // river can run along it) at a steeper angle (docs/plan/ce-outskirts-workshop-sizes.md §8.23).
  else {
    const scales = wallShareScales ?? [1, 0.96, 1.04, 0.92, 1.08];
    const naturalRivers = Object.values(doc.paths).filter(isNaturalRiverPath);
    if (!naturalRivers.length) attempts.push(...scales.map(scale => ({ rotation: 0, scale })));
    else {
      const ranked = scales
        .map((scale, idx) => {
          let sine = Infinity;
          try {
            sine = minRiverCrossingSine(preset(id, scale), naturalRivers);
          } catch {
            sine = -1;
          }
          return { scale, idx, sine, steep: sine >= RIVER_WALL_CROSSING_SINE };
        })
        .sort(
          (a, b) => Number(b.steep) - Number(a.steep) || (a.steep ? a.idx - b.idx : b.sine - a.sine || a.idx - b.idx)
        );
      attempts.push(...ranked.map(({ scale }) => ({ rotation: 0, scale })));
    }
  }
  return { attempts, resized, holdsCivic, wallPath, ringAt, outerRing, openLine, outerSource, preset };
}
