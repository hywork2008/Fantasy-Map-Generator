import RBush from "rbush";
import type { ResidentialHeightKind } from "@/city-editor/generators/buildingHeightPolicy";
import { convexHull, nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import { assignWardMix, pickGateSpots, pickShantySpots, type WardSpot } from "@/city-editor/generators/wards";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { GuildDomain } from "@/city-editor/types/contracts/burgSiteEconomy";
import type { WardKind } from "@/city-editor/types/geometry";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { vectorCommercePlan, vectorTownGates } from "./commerce";
import { CIVIC_PLAZA_ID } from "./market";
import { descriptorRoadIndex } from "./suburbs";
import { isNaturalRiverPath } from "./townMoat";

/** Street blocks this close are neighbours across a street; one this close to the wall line lies along it. */
const NEIGHBOUR_METERS = 14;
const WALL_METERS = 30;
/** A street block this close to a gate lies by it: across the gate's own street from the opening. */
const GATE_METERS = 15;
/** A market funnel's disks stand within this of their gate (`marketFunnelDisks`: 0.78 of at most 72 m, and a radius). */
const FUNNEL_GATE_METERS = 80;
/** The widest glacis an approach band keeps (frontier 70 m aside): rural 30 m. */
const SHANTY_GLACIS_METERS = 35;

export interface VectorWard {
  ward: WardKind;
  craftDomain?: GuildDomain;
}

const box = (points: Point[], pad = 0) => {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
};

function ringGap(a: Point[], b: Point[]): number {
  let best = Infinity;
  for (const [p, ring] of [
    [a, b],
    [b, a]
  ] as const)
    for (const q of p)
      for (let i = 0; i < ring.length; i++) {
        best = Math.min(best, pointSegmentDistance(q, ring[i], ring[(i + 1) % ring.length]));
        if (best < 1e-6) return 0;
      }
  return best;
}

/** The street block (perimeter cell) a parcel district belongs to. */
export const streetBlockOf = (districtId: string) => districtId.replace(/:parcel:\d+$/, "");

/**
 * The economic wards of a town's districts by the mesh editor's ward mix (P6g, `assignWardMix`): the FMG economy's
 * craftsman streets by guild, merchant streets by commerce rank, patricians, slums, administration, military and
 * the rest, each taking the street block the mesh editor's location rules score best. Only districts of the town
 * (inside the wall, or the core of an open town) take a ward; the rest keep none. The map holds both the street
 * blocks and their parcel districts.
 */
export function assignVectorWards(
  doc: VectorCityDocument,
  districts: readonly { id: string; inside: boolean; core: boolean; polygon: VectorPolygon }[],
  options: {
    shanty?: boolean;
    cityRadiusMeters?: number;
    /** Whether a street block lies at the edge of an unwalled town in uneven blocks, open to the fields. */
    atEdge?: (blockId: string) => boolean;
  } = {}
): Map<string, VectorWard> {
  // A ward is a street block, as a mesh cell is in the mesh editor; its parcels share it.
  const group = (core: boolean) => {
    const groups = new Map<string, Point[]>();
    for (const d of districts) {
      if (d.core !== core) continue;
      const key = streetBlockOf(d.id);
      groups.set(key, [...(groups.get(key) ?? []), ...d.polygon.outer]);
    }
    return [...groups].map(([id, points]) => ({ id, ring: convexHull(points) })).filter(t => t.ring.length >= 3);
  };
  const town = group(true),
    out = new Map<string, VectorWard>(),
    // The town's walls: a castle's curtain does not wall the town (castle overhaul C2).
    walls = townWallPaths(doc).map(p => samplePath(p).map(q => q.point)),
    site = doc.site;
  if (town.length) {
    const spots: WardSpot[] = town.map((d, i) => ({
      id: i,
      polygon: d.ring,
      centroid: polygonCentroid(d.ring),
      neighbors: []
    }));
    const index = new RBush<ReturnType<typeof box> & { id: number }>();
    index.load(spots.map(s => ({ ...box(s.polygon), id: s.id })));
    for (const s of spots)
      s.neighbors = index
        .search(box(s.polygon, NEIGHBOUR_METERS))
        .filter(o => o.id !== s.id && ringGap(s.polygon, spots[o.id].polygon) <= NEIGHBOUR_METERS)
        .map(o => o.id)
        .sort((a, b) => a - b);
    const plaza = doc.environment?.features[CIVIC_PLAZA_ID],
      // The market street of a town generated with approach commerce (P9f), and the gate wards: the street blocks by
      // each gate, by chance or by the gate's measured share of the cargo.
      commerce = vectorCommercePlan(doc),
      // The market funnel inside a gate keeps houses off its street (`inMarketFunnel`), the further the longer the way
      // to the plaza: the blocks by that gate stand past it.
      funnelReach = (gate: Point) =>
        Math.max(
          0,
          ...(commerce?.funnel ?? [])
            .map(d => Math.hypot(d.center[0] - gate[0], d.center[1] - gate[1]) + d.radius)
            .filter(r => r <= FUNNEL_GATE_METERS)
        ),
      gateSpots = pickGateSpots(spots, {
        seed: doc.recipe.seed,
        gates: vectorTownGates(doc).map(g => g.point),
        walled: walls.length > 0,
        touches: (spot, gate) => {
          const reach = GATE_METERS + funnelReach(gate);
          return spot.polygon.some(
            (p, i) => pointSegmentDistance(gate, p, spot.polygon[(i + 1) % spot.polygon.length]) <= reach
          );
        },
        commerce
      });
    const { wards, craftDomains } = assignWardMix(spots, {
      assigned: new Map(gateSpots.map(i => [i, "gate" as const])),
      commerce,
      seed: doc.recipe.seed,
      plazaAnchor: plaza ? polygonCentroid(plaza.boundary.outer) : (site?.center ?? [0, 0]),
      walled: walls.length > 0,
      touchesWall: spot =>
        walls.some(line =>
          spot.polygon.some(p => line.slice(1).some((b, i) => pointSegmentDistance(p, line[i], b) <= WALL_METERS))
        ),
      economy: site?.descriptor?.economy,
      rivers: Object.values(doc.paths)
        .filter(isNaturalRiverPath)
        .map(p => samplePath(p).map(q => q.point))
    });
    // A park at the edge would lie bare among the fields there: it changes places with a craftsmen's block the town
    // surrounds, the nearest to it.
    if (options.atEdge)
      for (const [i, ward] of [...wards].filter(([i, w]) => w === "park" && options.atEdge!(town[i].id))) {
        const [j] =
          [...wards]
            .filter(([k, w]) => w === "craftsmen" && !options.atEdge!(town[k].id))
            .map(([k]) => {
              const [a, b] = [spots[i].centroid, spots[k].centroid];
              return [k, Math.hypot(a[0] - b[0], a[1] - b[1])] as const;
            })
            .sort((a, b) => a[1] - b[1] || a[0] - b[0])[0] ?? [];
        if (j === undefined) break;
        wards.set(i, "craftsmen");
        wards.set(j, ward);
        const domain = craftDomains.get(j);
        craftDomains.delete(j);
        if (domain) craftDomains.set(i, domain);
      }
    // A Japanese town kept no public lawns (docs/plan/ce-meshless-japanese-plot-patterns.md §5.4).
    const lawns = plotRegionOf(doc.context.requestedSettings?.plotFabric) !== "japan";
    for (const [i, drawn] of wards) {
      const ward = drawn === "park" && !lawns ? "craftsmen" : drawn,
        craftDomain = craftDomains.get(i);
      out.set(town[i].id, craftDomain ? { ward, craftDomain } : { ward });
    }
  }
  // The extramural shanty (P6h): street blocks beyond the wall on the busiest approaches.
  if (options.shanty) {
    const center = site?.center ?? [0, 0],
      local = (p: Point): Point => [p[0] - center[0], p[1] - center[1]],
      // Blocks wholly in the glacis hold no house (P7a), so the shanty takes land reaching past it.
      beyond = group(false).filter(
        d =>
          !walls.length ||
          d.ring.some(q => Math.min(...walls.map(w => nearestOnPolyline(q, w).dist)) >= SHANTY_GLACIS_METERS)
      ),
      descriptorRoads = site?.descriptor?.roads ?? [],
      owned = new Set(doc.urban?.ownedPaths ?? []),
      roads = Object.values(doc.paths)
        .filter(p => p.role === "road" && !owned.has(p.id))
        .map(p => {
          const fmg = descriptorRoadIndex(descriptorRoads, p.id),
            line = samplePath(p).map(q => local(q.point)),
            end = [line[0], line.at(-1)!].sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0];
          return { end, traffic: fmg >= 0 ? (descriptorRoads[fmg].traffic ?? 0) : 0 };
        })
        .sort((a, b) => b.traffic - a.traffic);
    const picked = pickShantySpots(
      beyond.map((d, i) => {
        const ring = d.ring.map(local);
        return { id: i, polygon: ring, centroid: polygonCentroid(ring), neighbors: [] };
      }),
      {
        seed: doc.recipe.seed,
        walls: walls.map(line => line.map(local)),
        roadEnds: roads.map(r => r.end),
        cityRadiusMeters: options.cityRadiusMeters ?? 0,
        walled: walls.length > 0
      }
    );
    for (const i of picked) out.set(beyond[i].id, { ward: "shanty" });
  }
  for (const d of districts) {
    const ward = out.get(streetBlockOf(d.id));
    if (ward && d.id !== streetBlockOf(d.id)) out.set(d.id, ward);
  }
  return out;
}

/** The mesh editor's height kind of a house in a ward (`buildingHeightPolicy`): patricians build rich, merchants
 * and the market commercial. */
export function wardHeightKind(ward: WardKind | undefined): ResidentialHeightKind {
  if (ward === "patriciate") return "rich";
  if (ward === "market" || ward === "merchant") return "commercial";
  return "ordinary";
}
