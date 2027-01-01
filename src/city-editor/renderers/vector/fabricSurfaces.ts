import { lotMassing, massingContext } from "@/city-editor/generators/buildingMassing";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { alignTerraceRoofs } from "@/city-editor/generators/terraceRoofs";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import {
  cellHouseCount,
  cellHouseRing,
  fabricHouseId,
  unpackLine,
  unpackPoints
} from "@/city-editor/generators/vector/fabric/pack";
import { vectorSiteBiome } from "@/city-editor/generators/vector/generation/housingCulture";
import { vectorHouseHeightKey, vectorHousingHeights } from "@/city-editor/generators/vector/generation/housingHeights";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { EXPOSURE_MAX_METERS } from "@/city-editor/generators/vector/terrain";
import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { BurgSiteBiome } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorFabricLines } from "@/city-editor/types/vector/fabric";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { capitalWalls, isMansionFront, mansionGardenTrees, mansionGround } from "./capitalWalls";
import type { DrawnTerrain } from "./finishedGround";
import { gardenTrees } from "./gardenTrees";
import { vectorHouseAppearance } from "./houseAppearance";
import { vectorJapaneseHouse } from "./japaneseHouses";
import { hasWhiteStores, type JapaneseModel, japaneseHouseModel, japaneseModelFabric } from "./japaneseModels";
import { type EnclosureStyle, plotEnclosures } from "./plotEnclosures";
import { burgagePlotSurfaces, COMPOUND_LEAST_METERS, plotDoorOf, tenementDoorOf } from "./plotSurfaces";
import { cellPrivies, facilityPrivies, offRoads, type Privies, privySurface } from "./privies";
import type { VectorRenderSurface } from "./renderDataTypes";
import { STREET_REACH_METERS, type SurfacePlacer } from "./surfacePlacer";
import type { TownFlora } from "./townFlora";
import { vectorVillageProfile, villageHouse3d } from "./villageHouses";

/** Storey height of generated houses. */
export const FABRIC_STOREY_METERS = 3.2;

/** What bounds the plots: walls, the ditches of Japanese homesteads, hedges within a village's moat, or the earthen walls
 * of a castle town's compounds. */
const PLOT_ENCLOSURES: Partial<Record<PlotFabric, "ditch" | "hedge" | "earth-wall" | "none">> = {
  "jp-clustered-village": "ditch",
  "jp-moated-village": "hedge",
  "jp-castle-town": "earth-wall",
  // `capitalWalls` lays them.
  "jp-capital-town": "none"
};
/** What stands for these in the 3D view of a town of Japanese models. */
const MODELLED_ENCLOSURES: Partial<Record<PlotFabric, EnclosureStyle>> = {
  "jp-moated-village": "brush",
  "jp-castle-town": "wall"
};
/** How far a garden's trees keep from what bounds its plot, which these lay within it. */
const GARDEN_EDGE_METERS = { ditch: 2.4, hedge: 1.8, "earth-wall": 1.8, wall: 0.9, none: 0.9 } as const;
const plotEnclosure = (fabric: PlotFabric | undefined) => (fabric && PLOT_ENCLOSURES[fabric]) ?? "wall";

/** The generated districts: streets and lanes, plots with their yard trees, and the houses of each street block. */
export function addFabricSurfaces({
  doc,
  terrain,
  placer: { surfaces, entrances, streetLevel, reachedFloor, plinth, add },
  frame,
  center,
  extent,
  houses: drawHouses,
  warnings,
  flora,
  yardTrees,
  streetWalls
}: {
  doc: VectorCityDocument;
  terrain: DrawnTerrain;
  placer: SurfacePlacer;
  frame: VectorPolygon;
  center: Point;
  extent: number;
  /** Whether the drawn stage has its houses. */
  houses: boolean;
  warnings: string[];
  /** The trees of the gardens; none where no trees grow. */
  flora: TownFlora | undefined;
  yardTrees: VectorLandscapeTree[];
  /** Takes the pieces of the walls of a capital's blocks, of the hedges round plots, and the privies in their yards. */
  streetWalls: JapaneseModel[];
}): void {
  if (!doc.fabric) return;
  const withinFrame = (ring: Point[]) =>
    ring.every(
      p =>
        p[0] > center[0] - extent / 2 &&
        p[0] < center[0] + extent / 2 &&
        p[1] > center[1] - extent / 2 &&
        p[1] < center[1] + extent / 2
    ); // Streets of a district and lanes of a street block are drawn as one surface: their union, because lines
  // overlap at every junction. A union over the clipping budget falls back to one surface per line.
  const surface = (id: string, points: Point[], widthMeters: number): VectorPolygon | undefined => {
    try {
      const path: VectorPath = {
        id,
        revision: 0,
        role: "road",
        origin: "automatic",
        editPolicy: "editable",
        source: curveSource(points, "polyline", false),
        width: { leftMeters: widthMeters / 2, rightMeters: widthMeters / 2, stations: [] }
      };
      return pathSurface(path);
    } catch {
      warnings.push(`fabric-line:${id}`);
      return undefined;
    }
  };
  const road = (id: string, polygons: VectorPolygon[]) =>
    add({ id, kind: "road", polygons, color: "#c7ae84", heightMeters: 0.04, elevationMeters: 0.02 });
  const lines = (
    owner: string,
    kind: "s" | "l",
    packed: VectorFabricLines,
    origin: Point,
    detached: { index: number }[] = []
  ) => {
    const parts: [string, VectorPolygon][] = [];
    for (let i = 0; i < packed.widths.length; i++) {
      // A line moved to a `VectorPath` is drawn as that path.
      if (detached.some(l => l.index === i)) continue;
      const id = `${owner}~${kind}${i}`,
        polygon = surface(id, unpackLine(packed, i, origin), packed.widths[i]);
      if (polygon) parts.push([id, polygon]);
    }
    if (!parts.length) return;
    try {
      road(
        `${owner}~${kind}`,
        regionBoolean(
          parts.map(p => p[1]),
          [],
          "union",
          false
        )
      );
    } catch {
      for (const [id, polygon] of parts) road(id, [polygon]);
    }
  };
  // The mesh editor's massing rules read the period, climate and culture of the FMG burg.
  const descriptor = doc.site?.descriptor,
    house = vectorJapaneseHouse(doc),
    massing = massingContext({
      ...(house ? { house } : {}),
      period: doc.context.historicalPeriod,
      // A standalone town's chosen biome too (P9j-3), as the mesh editor's massing reads the city's biome.
      biome: descriptor?.biome ?? (vectorSiteBiome(descriptor, doc.context.requestedSettings) as BurgSiteBiome),
      civilization: descriptor?.civilization,
      seed: doc.recipe.seed
    }),
    heights = vectorHousingHeights(doc),
    appearance = vectorHouseAppearance(doc),
    // A roadside village draws its single-storey buildings with the Opus village models (plan V4).
    villageProfile = vectorVillageProfile(doc),
    japaneseFabric = japaneseModelFabric(doc);
  for (const district of Object.values(doc.fabric.districts))
    lines(district.id, "s", district.streets, district.origin, district.detachedLines);
  const facilitySites = Object.values(doc.placements).flatMap(p =>
    p.building?.kind === "facility" ? [p.site.outer] : []
  );
  const modelled = japaneseFabric && MODELLED_ENCLOSURES[japaneseFabric];
  const whiteStores = hasWhiteStores(doc.context.historicalPeriod);
  if (modelled) streetWalls.push(...plotEnclosures(Object.values(doc.fabric.cells), modelled, facilitySites));
  const roads = surfaces.filter(s => s.kind === "road").flatMap(s => s.polygons);
  const addPrivies = (id: string, privies: Privies) => {
    const { models, rings } = offRoads(privies, roads);
    if (!rings.length) return;
    add(privySurface(id, rings));
    streetWalls.push(...models);
  };
  if (japaneseFabric && drawHouses)
    for (const placement of Object.values(doc.placements)) addPrivies(placement.id, facilityPrivies(placement));
  for (const cell of Object.values(doc.fabric.cells)) {
    lines(cell.id, "l", cell.lanes, cell.origin, cell.detachedLines);
    // Burgage plots (docs/plan/ce-burgage-plot-fabric.md B4): yards and their boundary walls, under the houses.
    // On relief each house's floor is levelled first: its yard's terraces start from it (natural relief §5.7).
    const plotDoor = plotDoorOf(cell),
      tenementDoor = japaneseFabric ? tenementDoorOf(cell) : undefined,
      doorOf = (i: number, ring: Point[]) => (cell.houses.dwellings[i] > 1 && tenementDoor?.(ring)) || plotDoor(ring),
      floors = new Map<number, { floor: number; low: number; high: number }>();
    if (terrain.relief)
      for (let i = 0; i < cellHouseCount(cell); i++) {
        const ring = cellHouseRing(cell, i),
          [door, access] = doorOf(i, ring) ?? unpackPoints(cell.houses.entrances, cell.origin, 2 * i, 2 * i + 2),
          // A front house takes the street's level; a rear house set back in its yard levels its floor to its own
          // doorway's ground so its door meets the yard naturally (§5.1).
          nearStreet = nearestOnPolyline(access, [...ring, ring[0]]).dist <= STREET_REACH_METERS,
          { level, entry } = reachedFloor(
            ring,
            access,
            nearStreet ? streetLevel(access) : undefined,
            door,
            EXPOSURE_MAX_METERS
          );
        floors.set(i, level);
        entrances.push({ id: fabricHouseId(cell.id, i), floor: level.floor, level: entry ?? null });
      }
    const inMansion = doc.urban?.settings.plotFabric === "jp-capital-town" ? mansionGround(cell) : () => false;
    if (cell.plots && cellHouseCount(cell)) {
      // Yards and plot walls follow the natural relief without cutting the ground mesh, avoiding sawtooth cuts along
      // plot edges; buildings keep level floors and stone plinths (§5.1, §5.7).
      const plotSurfaces = burgagePlotSurfaces(
        cell,
        warnings,
        facilitySites,
        plotEnclosure(doc.urban?.settings.plotFabric)
      );
      plotSurfaces.forEach(add);
      const capital = doc.urban?.settings.plotFabric === "jp-capital-town";
      if (capital) {
        const walls = capitalWalls(cell, facilitySites);
        walls.surfaces.forEach(add);
        streetWalls.push(...walls.models);
      }
      // The gardens' trees, clear of every house and of every facility's whole site (B5).
      const houseRings = Array.from({ length: cellHouseCount(cell) }, (_, i) => cellHouseRing(cell, i)),
        privies =
          japaneseFabric && drawHouses
            ? cellPrivies(cell, japaneseFabric, doc.context.historicalPeriod, facilitySites)
            : undefined,
        blocked = [...houseRings, ...facilitySites, ...(privies?.rings ?? [])],
        enclosure = plotEnclosure(doc.urban?.settings.plotFabric);
      if (privies) addPrivies(cell.id, privies);
      if (capital) yardTrees.push(...mansionGardenTrees(cell, blocked));
      if (flora)
        yardTrees.push(
          ...gardenTrees(cell, blocked, flora, {
            // The small plots of a castle town have no earth wall.
            edgeMeters: frontage =>
              GARDEN_EDGE_METERS[enclosure === "earth-wall" && frontage < COMPOUND_LEAST_METERS ? "none" : enclosure],
            skip: front => capital && isMansionFront(front),
            deepEaves: !!japaneseFabric
          })
        );
    }
    if (!drawHouses) continue;
    // One surface per street block: 2D draws it as one path, 3D batches it by storeys.
    const detached = new Set(cell.detached),
      polygons: VectorPolygon[] = [],
      houses: NonNullable<VectorRenderSurface["houses"]> = {
        ids: [],
        heightsMeters: [],
        elevationsMeters: [],
        massing: [],
        appearance: [],
        doors: []
      },
      plain: { id: string; massing: BuildingMassing; dwellings: number }[] = [],
      plainRings: Point[][] = [];
    if (villageProfile) houses.village = [];
    for (let i = 0; i < cellHouseCount(cell); i++) {
      if (detached.has(i)) continue;
      const id = fabricHouseId(cell.id, i),
        ring = cellHouseRing(cell, i),
        parts = withinFrame(ring)
          ? [{ outer: ring, holes: [] }]
          : regionBoolean([{ outer: ring, holes: [] }], [frame], "intersection"),
        [door, access] = doorOf(i, ring) ?? unpackPoints(cell.houses.entrances, cell.origin, 2 * i, 2 * i + 2),
        level = terrain.relief ? (floors.get(i) ?? terrain.floorAt(ring, access)) : undefined,
        elevation = level ? level.floor : 0.1 + (terrain.hasRelief ? terrain.foundationAt(id, ring) : 0);
      if (level) plinth(id, ring, level);
      for (const part of parts) {
        polygons.push(part);
        houses.ids.push(id);
        houses.doors!.push([door, access]);
        houses.heightsMeters.push(cell.houses.storeys[i] * FABRIC_STOREY_METERS);
        houses.elevationsMeters.push(elevation);
        if (houses.village) {
          houses.village.push(villageHouse3d(cell, i, villageProfile!, id));
          continue;
        }
        const storeys = cell.houses.storeys[i];
        plainRings.push(part.outer);
        plain.push({
          id,
          dwellings: cell.houses.dwellings[i],
          massing: lotMassing(
            massing,
            { polygon: part.outer, role: "main" },
            storeys,
            heights.floors(vectorHouseHeightKey(cell.id, cell.houses.draws[i]), storeys),
            undefined,
            id
          )
        });
      }
    }
    // Houses that share walls roof as a terrace (house-kit.md §5.2): ridges along the row, no hip between houses.
    if (!houses.village && plain.length > 1) {
      const aligned = alignTerraceRoofs(plain.map((house, k) => ({ polygon: plainRings[k], massing: house.massing })));
      aligned.forEach((massing, k) => {
        plain[k].massing = massing;
      });
    }
    for (const styled of appearance(cell.id, !cell.inside, plain)) {
      houses.massing!.push(styled.massing);
      houses.appearance!.push(styled.appearance);
    }
    if (japaneseFabric)
      houses.japanese = plain.map(({ id, massing, dwellings }, k) =>
        japaneseHouseModel(japaneseFabric, {
          id,
          ring: plainRings[k],
          door: houses.doors![k][0],
          dwellings,
          partyWalls: !!massing.roof.partyWalls?.length,
          mansion: inMansion(plainRings[k]),
          whiteStores
        })
      );
    if (polygons.length)
      surfaces.push({
        id: cell.id,
        kind: "building",
        polygons,
        color: "#99816b",
        heightMeters: Math.max(...houses.heightsMeters),
        elevationMeters: Math.min(...houses.elevationsMeters),
        buildingKind: "housing",
        houses
      });
  }
}
