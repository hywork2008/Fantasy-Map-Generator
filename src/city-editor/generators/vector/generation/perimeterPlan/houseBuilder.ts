import RBush from "rbush";
import { isCompactV2Fabric } from "@/city-editor/generators/compactBlocks";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { packPoints, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { vectorHouseHeightKey, vectorHousingHeights } from "@/city-editor/generators/vector/generation/housingHeights";
import { perimeterHouseDwellings } from "@/city-editor/generators/vector/generation/urbanCapacity";
import { gateOpening, junctionSurface, riverBridgeDecks } from "@/city-editor/generators/vector/geometry/network";
import { regionArea, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { surfacesOverlap } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { boxOf } from "./boxes";
import type { BuildOrder } from "./buildOrder";
import type { LiftableHouse } from "./growthPressure";
import { liftUnderPressure } from "./growthPressure";
import type { HouseRules, PlannedHouse, TownCells } from "./houseRules";
import type { LotFit, OccupiedIndex } from "./lotFit";
import { fittedLot, squaredLot } from "./lotFit";
import type { HouseDoor, LineIndex } from "./plotEntrances";
import { plotEntrance } from "./plotEntrances";
import { packedRing } from "./records";
import type { VectorPerimeterPlan } from "./types";

/** Houses farther than this from the streets of an unwalled town's edge stand behind its front row. */
const EDGE_FRONT_METERS = 12;

/** A house as the record keeps it. */
export interface AdoptedHouse {
  ring: number[];
  storeys: number;
  dwellings: number;
  entrance: number[];
  draw: number;
}

const indexed = (polygons: readonly VectorPolygon[]): OccupiedIndex => {
  const index: OccupiedIndex = new RBush();
  index.load(polygons.map(polygon => ({ ...boxOf(polygon.outer), polygon })));
  return index;
};

/** The ground houses keep off, exactly or but for a sliver. */
function takenGround(doc: VectorCityDocument) {
  // Gate openings and junction discs are checked exactly as validation does: a lot may share a sliver with a
  // neighbour, never with them (P4a: wall shapes bring lots up to water gates and road ends).
  const protectedLand: VectorPolygon[] = [
    ...Object.values(doc.connections.gates).map(g => ({ outer: gateOpening(doc, g), holes: [] })),
    ...Object.keys(doc.connections.nodes).flatMap(id => {
      const junction = junctionSurface(doc, id);
      return junction ? [junction] : [];
    }),
    ...riverBridgeDecks(doc)
  ];
  return {
    protectedIndex: indexed(protectedLand),
    occupied: indexed([...vectorOccupiedSites(doc, "reserved"), ...protectedLand]),
    /** Facility outlines: a lot they cut keeps the rest of itself. */
    cutters: new Set(
      Object.values(doc.placements).flatMap(p =>
        p.building?.kind === "facility" && p.origin === "automatic" ? p.building.reserved : []
      )
    )
  };
}

/** The streets, lanes and roads a door may open onto. */
function doorLineIndex(doc: VectorCityDocument, plan: VectorPerimeterPlan): LineIndex {
  const index: LineIndex = new RBush();
  index.load([
    ...plan.districts
      .flatMap(d => [...d.streets.filter((_, i) => !d.back?.has(i)), ...d.cells.flatMap(c => c.lanes)])
      .map(l => ({ ...boxOf(l.points), points: l.points })),
    ...Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => {
        const points = samplePath(p).map(s => s.point);
        return { ...boxOf(points), points };
      })
  ]);
  return index;
}

/** The shortest way from the middle of a house side to a line within `reach`. */
function nearestDoor(polygon: Point[], lines: LineIndex, reach: number): HouseDoor | undefined {
  const near = lines.search(boxOf(polygon, reach)).map(item => item.points);
  let best: HouseDoor | undefined;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length],
      mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const points of near) {
      const hit = nearestOnPolyline(mid, points);
      if (!best || hit.dist < best.distance) best = { from: mid, to: hit.point, distance: hit.dist };
    }
  }
  return best;
}

/** Builds houses on the plan's lots one by one, each where the ones before leave room. */
export function createHouseBuilder(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  cells: TownCells,
  { rank, budgeted }: BuildOrder,
  rules: HouseRules
) {
  const { growth, outskirts, heightKind } = rules,
    heights = vectorHousingHeights(doc),
    { protectedIndex, occupied, cutters } = takenGround(doc),
    lines = doorLineIndex(doc, plan),
    plotsOf = new Map(plan.districts.flatMap(d => d.cells.map(c => [c.id, c.plots?.length ? c.plots : undefined]))),
    relief = doc.environment?.relief ? vectorTerrain(doc) : undefined,
    adopted = new Map<string, AdoptedHouse[]>(),
    held: PlannedHouse[] = [],
    liftable: LiftableHouse[] = [],
    /** Farmsteads whose house stands: their outbuildings follow it. */
    farmsteads = new Set<string>(),
    built = { dwellings: 0, houses: 0 };

  const onProtected = (polygon: Point[]) =>
    protectedIndex.search(boxOf(polygon)).some(o => surfacesOverlap({ outer: polygon, holes: [] }, o.polygon));

  // A village house is a single-storey home of one household; its barn houses no one (plan §14.2).
  // On compact-v2, rear outbuildings inside deep yards stay 1–2 storeys lower than the street houses.
  const storeysOf = (house: PlannedHouse, polygon: Point[], inside: boolean) => {
    const base =
      plan.village || plan.oneHousehold
        ? 1
        : heights.storeys(
            vectorHouseHeightKey(house.cellId, rank.get(house)!),
            house.cellId,
            // Behind the front row of an unwalled town's edge the houses are as low as beyond a wall.
            inside && (outskirts?.depth(house.districtId, polygon) ?? 0) <= EDGE_FRONT_METERS,
            heightKind(house.cellId)
          );
    return house.rear && isCompactV2Fabric(plan.compactFabric) ? Math.max(1, Math.min(2, base - 1)) : base;
  };

  /** A near-rectangular lot is squared (v17) when that costs it no dwelling and touches nothing it did not.
   * On `subdivided`, lots keep their exact line-cut polygonal shapes so adjacent buildings meet without gaps. */
  const squaredFit = (fit: LotFit, origin: Point, dwellingsOf: (area: number) => number): LotFit => {
    const { polygon } = fit,
      square = plan.compactFabric === "subdivided" ? polygon : squaredLot(polygon),
      ring = square === polygon ? undefined : packedRing(square, origin);
    if (!ring) return fit;
    const squared = unpackPoints(ring, origin),
      site = { outer: squared, holes: [] };
    return dwellingsOf(regionArea(site)) === dwellingsOf(regionArea({ outer: polygon, holes: [] })) &&
      !occupied.search(boxOf(squared)).some(o => regionsOverlap([site], [o.polygon], 1e-5)) &&
      !onProtected(squared)
      ? { ring, polygon: squared }
      : fit;
  };

  /** On a burgage plot the door is the plot's: a front house opens onto its street, a house behind it onto the
   * court towards the front, reached through the front house or the plot's side passage. Elsewhere the entrance
   * faces the nearest lane, street or road. */
  const doorOf = (polygon: Point[], cellId: string) =>
    plotEntrance(polygon, plotsOf.get(cellId), lines) ??
    nearestDoor(polygon, lines, 12) ??
    (plan.compactFabric === "subdivided" ? nearestDoor(polygon, lines, 32) : undefined);

  /** Adopts one house if its lot fits; it is `held` when it waits for the second pass. `spare` builds a growth lot on a
   * row its plan left open. */
  const adopt = (house: PlannedHouse, pass: number, spare = false): void => {
    const cell = cells.get(house.cellId),
      draw = rank.get(house)!;
    // An outbuilding comes with its farmstead's house, drawn or not.
    if (
      !cell ||
      (!house.outbuilding && house.draw >= rules.lotOccupancy) ||
      rules.cleared?.[house.cellId]?.includes(draw)
    )
      return;
    const { origin, inside } = cell,
      fit = fittedLot(house, origin, occupied, cutters);
    if (!fit || onProtected(fit.polygon)) return;
    if (!rules.keepsLot(house.cellId, fit.polygon, pass === 1, spare)) {
      if (!pass) held.push(house);
      return;
    }
    const storeys = storeysOf(house, fit.polygon, inside),
      dwellingsOf = (area: number) =>
        house.outbuilding
          ? 0
          : house.households
            ? // What a facility leaves of a long house holds as many homes as still fit.
              Math.max(1, Math.round((house.households * area) / regionArea({ outer: house.polygon, holes: [] })))
            : plan.village || plan.oneHousehold
              ? 1
              : perimeterHouseDwellings(area, storeys),
      // Squaring a lot changes no dwelling.
      dwellings = dwellingsOf(regionArea({ outer: fit.polygon, holes: [] })),
      { ring, polygon } = squaredFit(fit, origin, dwellingsOf),
      door = doorOf(polygon, house.cellId);
    // On relief a lot whose house would stand too high downhill, or on too steep ground, stays unbuilt (P8c).
    if (!door || (relief && !relief.buildable(polygon, door.to))) return;
    // A growth lot takes its region's budget; one past it waits for the second pass, as a lot the town may need.
    if (!pass && growth && budgeted(house)) {
      const region = growth.region(polygon, spare);
      if (!region || (growth.budget[region] ?? 0) < dwellings) {
        held.push(house);
        return;
      }
      growth.budget[region] -= dwellings;
    }
    const entry = { ring, storeys, dwellings, entrance: packPoints([door.from, door.to], origin), draw },
      list = adopted.get(house.cellId) ?? [],
      site = { outer: polygon, holes: [] };
    list.push(entry);
    adopted.set(house.cellId, list);
    // A house of the town that may rise under growth pressure (P9e-3): a front house of a town lot.
    if (heights.pressureStoreys && !plan.village && !plan.oneHousehold && !house.outbuilding && !house.rear && inside)
      liftable.push({
        entry,
        key: vectorHouseHeightKey(house.cellId, draw),
        footprint: regionArea(site),
        kind: heightKind(house.cellId)
      });
    // CE lots may overlap their neighbours by a few square centimetres; an adopted house is occupancy too, so
    // a later lot never shares land with it and any house can become a placement (S2.1e2).
    occupied.insert({ ...boxOf(polygon), polygon: site });
    built.dwellings += dwellings;
    built.houses++;
    if (house.farmstead && !house.outbuilding) farmsteads.add(house.farmstead);
  };

  return {
    /** The houses standing, by street block. */
    adopted: adopted as ReadonlyMap<string, AdoptedHouse[]>,
    /** Lots that wait for the second pass. */
    held,
    /** What stands so far. */
    built: built as Readonly<typeof built>,
    adopt,
    hasFarmhouse: (farmstead: string) => farmsteads.has(farmstead),
    /** Raises the town's houses for `short` more dwellings; gives those added. */
    raise: (short: number): number => {
      const added = liftUnderPressure(doc.recipe.seed, heights, liftable, short);
      built.dwellings += added;
      return added;
    }
  };
}
export type HouseBuilder = ReturnType<typeof createHouseBuilder>;
