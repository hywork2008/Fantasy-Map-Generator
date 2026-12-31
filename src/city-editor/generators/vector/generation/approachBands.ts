import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { type ApproachBand, suburbanProfile } from "@/city-editor/generators/suburbanLanduse";
import { approachGrowthWeight } from "@/city-editor/generators/urbanGrowth";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { CASTLE_POSTERN_ID } from "./castleIds";
import { isCompoundSkeleton } from "./settlementGroup";
import { vectorTownExtent } from "./townExtent";

/** A road ending this close to the wall line ends at its gate. */
const GATE_METERS = 15;

/**
 * An open town's own land as one ring (P9e): the piece of its edge (`site.edge`, else its site) holding its centre,
 * else the largest. Undefined for a town with a wall, which bounds it instead, for a compound (a fort) and for a
 * roadside village,
 * whose houses line their roads already.
 */
export function openTownRing(doc: VectorCityDocument): Point[] | undefined {
  const site = doc.site;
  if (!site || townWallPaths(doc).some(p => !p.id.includes("inner"))) return undefined;
  if (doc.generation && isCompoundSkeleton(doc.generation.settings)) return undefined;
  if (isVillageFabric(doc.context.requestedSettings?.plotFabric)) return undefined;
  const land = site.edge ?? site.domain,
    piece =
      land.find(p => pointInPolygon(site.center, p.outer)) ??
      [...land].sort((a, b) => regionArea(b) - regionArea(a))[0];
  return piece?.outer;
}

/**
 * The approach land-use bands of a meshless town (P7a), by the mesh editor's rules (`suburbanProfile`): one band per
 * approach road beyond the wall, gate end first, profiled by its FMG traffic (trade from rank 0.5, else rural) with
 * the band's glacis clearance and ribbon length. An open town's bands start where its roads leave its land, with no
 * glacis (P9e). Empty for a town without approaches.
 */
export function vectorApproachBands(
  doc: VectorCityDocument,
  /** A coastal town's wall runs from shore to shore: closed across its ends (along the shore), it has approaches too
   * (docs/plan/ce-outskirts-workshop-sizes.md §8.11, §8.19). */
  options: {
    openWall?: boolean;
    /** The town's land runs on beyond its wall as residential outskirts (P9h-3): a road from the gate that ends on
     * another road's end runs on along it, so the band reaches past the town's land as it does from a wall at the
     * edge. By default, read from the generation's settings. */
    chain?: boolean;
  } = { openWall: true }
): { bands: ApproachBand[]; walls: Point[][]; ring?: Point[]; closed?: boolean; open?: boolean } {
  const walls = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(p => samplePath(p).map(s => s.point)),
    closed = townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner")),
    outer =
      closed ??
      (options.openWall ? townWallPaths(doc).find(p => !pathIsClosed(p) && !p.id.includes("inner")) : undefined);
  const openRing = outer ? undefined : openTownRing(doc);
  if (!outer && !openRing) return { bands: [], walls };
  const ring = outer ? samplePath(outer).map(s => s.point) : openRing!,
    wallGap = (q: Point) => nearestOnPolyline(q, [...ring, ring[0]]).dist,
    roads = doc.site?.descriptor?.roads ?? [],
    owned = new Set(doc.urban?.ownedPaths ?? []),
    chain = options.chain ?? (outer !== undefined && !!doc.generation?.settings.wallShare);
  const roadsOut = Object.values(doc.paths).filter(
      p => p.role === "road" && !owned.has(p.id) && p.id !== CASTLE_POSTERN_ID
    ),
    lines = new Map(roadsOut.map(p => [p.id, samplePath(p).map(s => s.point)])),
    candidates = roadsOut.filter(p => !pathIsClosed(p)),
    near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5;
  /** The road's line run on along the roads whose end meets its far end, outward from the town. */
  const chained = (id: string, line: Point[]): Point[] => {
    const used = new Set([id]);
    for (;;) {
      const end = line.at(-1)!,
        // Only a road leading on away from the wall, not a street back into the town.
        next = candidates.find(q => {
          if (used.has(q.id)) return false;
          const l = lines.get(q.id)!,
            far = near(l[0], end) ? l.at(-1)! : near(l.at(-1)!, end) ? l[0] : undefined;
          return !!far && wallGap(far) > wallGap(end) && !pointInPolygon(far, ring);
        });
      if (!next) return line;
      used.add(next.id);
      const l = lines.get(next.id)!,
        forward = near(l[0], end) ? l : [...l].reverse();
      line = [...line, ...forward.slice(1)];
    }
  };
  const bands = roadsOut.flatMap((p): ApproachBand[] => {
    let line = lines.get(p.id)!;
    if (!line.some(q => !pointInPolygon(q, ring))) return [];
    // Gate end first: the end inside the wall or nearest its line.
    const score = (q: Point) => (pointInPolygon(q, ring) ? -1 : wallGap(q));
    if (score(line.at(-1)!) < score(line[0])) line = [...line].reverse();
    if (score(line[0]) > GATE_METERS) return [];
    if (chain) line = chained(p.id, line);
    // The band starts at the gate: where the road leaves the wall, to within 2 m.
    line = line
      .slice(1)
      .flatMap((b, i): Point[] => {
        const a = line[i],
          n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
        return Array.from(
          { length: n },
          (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
        );
      })
      .concat([line.at(-1)!]);
    const out = line.findIndex(q => !pointInPolygon(q, ring));
    if (out < 0) return [];
    line = line.slice(out);
    if (line.length < 2) return [];
    const i = descriptorRoadIndex(roads, p.id),
      road = i >= 0 ? roads[i] : undefined,
      use =
        road && (road.traffic != null || road.trafficRank != null)
          ? { traffic: road.traffic ?? 0, trafficRank: road.trafficRank ?? 0, paved: road.group === "roads" }
          : null;
    const band = suburbanProfile(undefined, vectorTownExtent(doc), !!outer, use, {
      period: doc.context.historicalPeriod,
      seed: doc.recipe.seed,
      approachKey: p.id
    });
    return [{ groupId: p.id, points: line, ...band, ...(outer ? {} : { clearance: 0 }) }];
  });
  return { bands, walls, ring, closed: !!closed, open: !outer };
}

/** An approach band of an FMG burg with an urban-morphology profile, as the mesh editor grows it (`planUrbanGrowth`). */
export interface VectorGrowthBand extends ApproachBand {
  /** The approach's id in the mesh editor's growth plan, which seeds its rows. */
  growthId: string;
  /** Its share of the growth: the neighbouring towns' population, or the measured traffic (`approachGrowthSource`). */
  weight: number;
}

/**
 * The approaches along which an FMG burg with an urban-morphology profile grows beyond its wall (feature parity
 * P9b), by the mesh editor's rules (`planUrbanGrowth`): each approach weighs its neighbouring towns' population and
 * diplomacy, or with `approachGrowthSource: "traffic"` its share of the measured approach traffic, and a major
 * approach (weight 0.55 and more) grows out 150-500 m past its glacis, a minor one 50-180 m. A sea route grows nothing.
 * Undefined for a town without the profile, which keeps the land-use bands (`vectorApproachBands`).
 */
export function vectorGrowthBands(doc: VectorCityDocument, bands: ApproachBand[]): VectorGrowthBand[] | undefined {
  const profile = doc.site?.descriptor?.urbanMorphology;
  if (!profile) return undefined;
  const roads = doc.site?.descriptor?.roads ?? [],
    land = roads.filter(r => r.group !== "searoutes"),
    populations = land
      .flatMap(r => [...(r.nextBurgs ?? []), ...(r.nextBurg ? [r.nextBurg] : [])])
      .map(b => Math.log1p(b.population ?? 0)),
    byTraffic = doc.context.requestedSettings?.approachGrowthSource === "traffic",
    maxTrafficShare = byTraffic ? Math.max(0, ...land.map(r => r.approachTraffic?.share ?? 0)) : undefined;
  return bands.flatMap(band => {
    const road = roads[descriptorRoadIndex(roads, band.groupId)];
    if (road?.group === "searoutes") return [];
    const { weight } = approachGrowthWeight(
      road,
      Math.max(...populations, 0),
      Math.min(...populations, Infinity),
      maxTrafficShare
    );
    if (!(weight > 0)) return [];
    const major = weight >= 0.55;
    return [
      {
        ...band,
        length: major ? 150 + 350 * weight : 50 + 130 * weight,
        growthId: road?.approachId ?? `${profile.seed}:${band.groupId}`,
        weight
      }
    ];
  });
}

/** The descriptor road an FMG road path or one of its branches was imported from (`vectorInputFromDescriptor`), or -1. */
export function descriptorRoadIndex(roads: readonly { routeId: number }[], pathId: string): number {
  const [kind, route, index] = pathId.split(":");
  if (kind !== "fmg-road" && kind !== "fmg-branch") return -1;
  const i = Number(index);
  return Number.isInteger(i) && String(roads[i]?.routeId) === route ? i : -1;
}
