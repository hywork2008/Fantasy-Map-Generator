import type { BuildingAppearanceProfile } from "@/buildings/appearance/types";
import { townWallStyle } from "@/buildings/fortifications/townWallStyle";
import {
  type WaterGatePlacement,
  waterGateFootprint,
  waterGateLayout
} from "@/buildings/fortifications/waterGateLayout";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import type { TownWaterKind } from "@/city-editor/generators/townWater";
import { vectorAppearanceContext, vectorTownProfile } from "@/city-editor/generators/vector/generation/housingCulture";
import { cropVectorCityToMap } from "@/city-editor/generators/vector/generation/mapCrop";
import { ditchBand, isTownDitch } from "@/city-editor/generators/vector/generation/townMoat";
import { isTownMoatId } from "@/city-editor/generators/vector/generation/townMoatIds";
import { gateOpening, junctionSurface } from "@/city-editor/generators/vector/geometry/network";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { leperHospitalYard } from "@/city-editor/generators/vector/landmark";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { shownWaterPoints } from "@/city-editor/generators/vector/waterPoints";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import type { VectorStage } from "@/city-editor/types/vector/urban";
import { vectorBaseGround } from "./baseGround";
import { resolveBlockGroundStyle } from "./blockTextures";
import { drawnBridge } from "./bridgeSpan";
import { placeCastleWorks } from "./castleSurfaces";
import { vectorCommerceSurfaces } from "./commerce";
import { vectorDefenseSurfaces } from "./defense";
import { type EarthBank, earthBanks } from "./earthBanks";
import { addFabricSurfaces } from "./fabricSurfaces";
import { vectorFerryBoat, vectorFerryPiers, vectorFerrySurfaces } from "./ferry";
import { createFinishedGround, vectorReliefStreets } from "./finishedGround";
import { shopGardenTrees } from "./gardenTrees";
import {
  grassland,
  landUseSurfaces,
  openFields,
  paddyFurlongs,
  parkSurfaces,
  vectorWoods,
  waterPointSurfaces,
  wheatFurlongs
} from "./groundUseSurfaces";
import { vectorGuildSurfaces } from "./guild";
import { vectorHarborSurfaces } from "./harbor";
import { vectorInnSurfaces } from "./inn";
import { japaneseWorkshops } from "./japaneseHouses";
import { type JapaneseModel, japaneseModelFabric } from "./japaneseModels";
import { vectorOpenLandmarkSurfaces } from "./landmark";
import { vectorLandscapeSurfaces } from "./landscape";
import { vectorMonasterySurfaces } from "./monastery";
import { openGroundTrees } from "./openGroundTrees";
import { vectorOpenSpaces } from "./openSpaces";
import { outsideStairPrisms } from "./outsideStairs";
import { addFacilityPlinths, addFeatureSurfaces, addPlacementSurfaces } from "./placementSurfaces";
import { churchyardTrees, monasteryTrees } from "./precinctTrees";
import { PRIVY_ROLE } from "./privies";
import { settleSurfacesOnRelief } from "./reliefHeights";
import { ringCover } from "./reliefStreets";
import type { VectorRenderData, VectorRenderSurface } from "./renderDataTypes";
import { withRiverBanks } from "./riverBanks";
import { vectorRiverShores } from "./riverShores";
import { vectorRoadRibbons } from "./roadRibbons";
import { roadsideCrosses } from "./roadsideCrosses";
import { placedShowCastles } from "./showCastles";
import { shrinePrecincts } from "./shrinePrecincts";
import { vectorStructures } from "./structureMassing";
import { createSurfacePlacer } from "./surfacePlacer";
import { templeHallPlans, templeTrees } from "./templeTrees";
import { vectorTerrainMesh } from "./terrainMesh";
import { townClimate, townFlora } from "./townFlora";
import { vectorVillageProfile } from "./villageHouses";
import { vectorWatermillSurfaces } from "./watermill";
import { townWaysides, waysideSurface } from "./waysides";

/** The parts of a water gate the plan shows; a grate and its windlass lie within their bay. */
const WATER_GATE_PLAN: Partial<Record<WaterGatePlacement["role"], { color: string; elevation: number }>> = {
  bay: { color: "#7f766e", elevation: 0.14 },
  boom: { color: "#3f3a36", elevation: 0.14 },
  tower: { color: "#504740", elevation: 0.16 }
};

export function vectorRenderData(
  source: VectorCityDocument,
  stage: VectorStage = source.urban ? "housing" : "regions"
): VectorRenderData {
  assertVectorDocument(source);
  // A town generated wider than its map and not cut to it yet (its input or skeleton, before the urban pass) is drawn
  // as it will stand on its map (docs/plan/ce-meshless-widened-frame.md §10.2).
  const doc = cropVectorCityToMap(source);
  const urban = doc.urban?.inputRevision === doc.revision ? doc.urban : undefined,
    checkpoint = urban?.checkpoints.find(c => c.id === stage),
    // What the object and landmark tools stood beside the finished city is in no stage's list.
    byHand = (id: string) => stage === "housing" && id.startsWith("manual:"),
    hidden = new Set(
      checkpoint
        ? Object.keys(doc.paths).filter(id => !checkpoint.pathIds.includes(id) && !byHand(id))
        : stage === "inputs"
          ? Object.keys(doc.generation?.pathRevisions ?? {})
          : []
    );
  let paths = Object.values(doc.paths).filter(p => !hidden.has(p.id));
  const { extent, center } = drawnExtent(doc);
  const frame: VectorPolygon = {
      outer: [
        [center[0] - extent / 2, center[1] - extent / 2],
        [center[0] + extent / 2, center[1] - extent / 2],
        [center[0] + extent / 2, center[1] + extent / 2],
        [center[0] - extent / 2, center[1] + extent / 2]
      ],
      holes: []
    },
    warnings: string[] = [];
  /** Trees of the burgage plots' gardens (B5): derived from the plots when drawn, never saved. */
  const flora = townFlora(doc);
  const yardTrees: VectorLandscapeTree[] = [];
  const streetWalls: JapaneseModel[] = [];
  const terrain = withRiverBanks(vectorTerrain(doc));
  const hiddenFeatures = new Set(doc.environment?.hidden ?? []);
  const hiddenPaths = new Set(
    Object.values(doc.environment?.features ?? {})
      .filter(f => hiddenFeatures.has(f.id))
      .flatMap(f => f.pathIds)
  );
  for (const id of hiddenPaths) hidden.add(id);
  paths = paths.filter(p => !hiddenPaths.has(p.id));
  const roads = vectorReliefStreets(doc, terrain);
  const finished = createFinishedGround(terrain, roads),
    { groundAt, yardGroundAt, roadSurfaceAt } = finished;
  const placer = createSurfacePlacer({ doc, terrain, roads, finished, frame, hiddenPaths }),
    { surfaces, prisms, entrances, pendingStairs, add, plinth } = placer;
  for (const r of Object.values(doc.regions))
    add({
      id: r.id,
      kind: "region",
      polygons: doc.environment?.harbor
        ? regionBoolean([r], doc.environment.harbor.navigation.water, "difference")
        : [r],
      color: {
        forest: "#72976a",
        farm: "#b7ae71",
        park: "#a1bb87",
        cemetery: "#c1beb1",
        district: "#bfc8ab",
        reservation: "#bfc8ab"
      }[r.kind],
      heightMeters: 0,
      elevationMeters: 0.005
    });
  const early = urban && ["inputs", "skeleton", "regions"].includes(stage),
    nodes = (
      stage === "inputs" && doc.generation?.inputRevision === doc.revision
        ? (urban?.baseGeneration ?? doc.generation).inputNodes
        : Object.values(early ? urban.baseConnections.nodes : doc.connections.nodes)
    )
      .map(n => ({ ...n, anchors: n.anchors.filter(a => !hidden.has(a.pathId)) }))
      .filter(n => n.anchors.length),
    sceneDoc = { ...doc, connections: { ...doc.connections, nodes: Object.fromEntries(nodes.map(n => [n.id, n])) } };
  for (const n of nodes) {
    const j = junctionSurface(sceneDoc, n.id);
    if (j)
      add({ id: n.id, kind: "junction", polygons: [j], color: "#c7ae84", heightMeters: 0.03, elevationMeters: 0.02 });
  }
  if (
    ["regions", "blocksAndLanes", "facilities", "housing"].includes(stage) &&
    doc.generation?.inputRevision === doc.revision
  )
    for (const b of urban && stage === "regions" ? urban.baseGeneration.blocks : doc.generation.blocks) {
      const district = urban && stage !== "regions" ? urban.districts.find(d => d.id === b.id) : undefined;
      const ground = resolveBlockGroundStyle(doc, b, district);
      add({
        id: b.id,
        kind: "block",
        polygons: [b],
        color: ground.fallbackColor,
        pieceRole: ground.pieceRole,
        heightMeters: 0,
        elevationMeters: 0.01
      });
    }
  for (const p of paths.filter(p => p.role === "road"))
    add({
      id: p.id,
      kind: "road",
      polygons: [pathSurface(p)],
      color: "#c7ae84",
      heightMeters: 0.04,
      elevationMeters: 0.02
    });
  for (const w of doc.environment?.harbor ? [] : (doc.site?.water ?? []))
    add({ id: w.id, kind: "river", polygons: w.polygons, color: "#71abc4", heightMeters: 0, elevationMeters: 0.08 });
  // A harbour's water stands for the site's water and lies under its bridges, as the site's water does.
  const harbor = doc.environment?.harbor ? vectorHarborSurfaces(doc.environment.harbor) : [];
  surfaces.push(...harbor.filter(h => h.pieceRole === "harbor-water"));
  const defenseWalls = new Set(Object.values(doc.environment?.defenses ?? {}).flatMap(p => p.circuit.wallPathIds));
  for (const p of paths.filter(p => p.role !== "road" && !defenseWalls.has(p.id))) {
    if (p.role === "river" && doc.site?.water.some(w => w.riverPathId === p.id)) continue;
    const polygons =
      p.role === "wall"
        ? regionBoolean(
            [pathSurface(p)],
            Object.values(doc.connections.gates)
              .filter(g => g.wallPathId === p.id)
              .map(g => ({ outer: gateOpening(doc, g), holes: [] })),
            "difference"
          )
        : isTownMoatId(p.id)
          ? // Its mouths reach into the sea, whose water at the same level is already drawn there.
            regionBoolean(
              [pathSurface(p)],
              doc.site?.water.flatMap(w => (w.riverPathId ? [] : w.polygons)) ?? [],
              "difference"
            )
          : [pathSurface(p)];
    add({
      id: p.id,
      kind: p.role,
      polygons,
      color: p.role === "wall" ? "#655b53" : "#71abc4",
      heightMeters:
        p.role === "wall"
          ? (Object.values(doc.environment?.features ?? {}).find(f => f.pathIds.includes(p.id))?.settings
              .heightMeters ?? 10) * 0.6
          : 0,
      elevationMeters: p.role === "wall" ? 0.1 : 0.08
    });
  }
  const earthworks = earthBanks(doc);
  for (const piece of earthworks.surfaces) add(piece);
  streetWalls.push(...earthworks.gates);
  const structures = vectorStructures(doc);
  for (const g of Object.values(doc.connections.gates)) {
    if (g.kind !== "water" || hidden.has(g.wallPathId) || defenseWalls.has(g.wallPathId)) continue;
    const structure = structures.find(s => s.owner === g.wallPathId),
      gate = structure?.waterGates?.find(w => w.id === g.id),
      style =
        structure?.timberStyle ??
        townWallStyle(doc.context.historicalPeriod, doc.recipe?.seed ?? "") ??
        "late-medieval";
    if (!gate) continue;
    // 2D plan of the river's water gate: the outlines of the parts the 3D view stands there.
    const { point, inward } = gate.frame,
      layout = waterGateLayout({ ...gate, style, walkMeters: [gate.wallHeightMeters, gate.wallHeightMeters] });
    for (const [i, placement] of (layout?.placements ?? []).entries()) {
      const look = WATER_GATE_PLAN[placement.role];
      if (!look) continue;
      add({
        id: `water-gate:${g.id}:${placement.role}:${i}`,
        kind: "wall",
        pieceRole: "water-gate-2d",
        polygons: [{ outer: waterGateFootprint(placement, point, [-inward[0], -inward[1]]), holes: [] }],
        color: look.color,
        heightMeters: 0,
        elevationMeters: look.elevation
      });
    }
  }
  // The town's dry ditch: the relief itself is cut, and the band laid on it shows its bare earth.
  for (const work of doc.environment?.relief?.earthworks ?? [])
    if (work.kind === "ditch" && isTownDitch(work))
      add({
        id: work.id,
        kind: "region",
        pieceRole: "town-ditch",
        polygons: [ditchBand(work)],
        color: "#b39b76",
        heightMeters: 0,
        elevationMeters: 0.06
      });
  const waters = vectorWaterSurfaces(doc);
  for (const b of Object.values(doc.connections.bridges)) {
    if (hidden.has(b.roadPathId)) continue;
    // Its ground was raised, or dug, since it was laid: too little stands under its deck to draw it (dry bridge §3).
    if (terrain.dryBridges.some(d => d.id === b.id && !d.clear)) {
      warnings.push(`dry-bridge-low:${b.id}`);
      continue;
    }
    add({
      id: b.id,
      kind: "bridge",
      polygons: [{ outer: drawnBridge(doc, b, waters).deck, holes: [] }],
      color: b.structure === "stone" ? "#a69d8c" : "#a98050",
      heightMeters: 0.3,
      elevationMeters: terrain.hasRelief ? terrain.bridgeElevation(b.id) : 0.16
    });
  }
  const hiddenPlacements = new Set(
    Object.values(doc.environment?.features ?? {})
      .filter(f => hiddenFeatures.has(f.id))
      .flatMap(f => f.placementIds)
  );
  addPlacementSurfaces({
    doc,
    add,
    hiddenPlacements,
    checkpointIds: checkpoint && [...checkpoint.placementIds, ...Object.keys(doc.placements).filter(byHand)]
  });
  // Generated districts: streets and lanes from the lane stage, houses with the housing stage.
  if (!urban || ["blocksAndLanes", "facilities", "housing"].includes(stage))
    addFabricSurfaces({
      doc,
      terrain,
      placer,
      frame,
      center,
      extent,
      houses: !urban || stage === "housing",
      warnings,
      flora,
      yardTrees,
      streetWalls
    });
  addFeatureSurfaces({ doc, terrain, placer, frame, hiddenFeatures });
  // Ground reservations precede roads and walls in the plan view; details remain above them.
  const grounds = surfaces.filter(s => s.kind === "feature" && s.pieceRole === "ground" && s.heightMeters === 0);
  for (const ground of grounds) {
    surfaces.splice(surfaces.indexOf(ground), 1);
  }
  surfaces.unshift(...grounds);
  for (const plan of Object.values(doc.environment?.defenses ?? {}))
    surfaces.push(...vectorDefenseSurfaces(plan, frame));
  surfaces.push(...harbor.filter(h => h.pieceRole !== "harbor-water"));
  for (const ferry of Object.values(doc.environment?.ferries ?? {})) surfaces.push(...vectorFerrySurfaces(ferry));
  for (const house of Object.values(doc.environment?.monasteries ?? {}))
    surfaces.push(...vectorMonasterySurfaces(house));
  if (doc.environment?.guilds) surfaces.push(...vectorGuildSurfaces(doc.environment.guilds));
  if (doc.environment?.inns) surfaces.push(...vectorInnSurfaces(doc.environment.inns));
  if (doc.environment?.commerce) surfaces.push(...vectorCommerceSurfaces(doc.environment.commerce));
  if (doc.environment?.watermills) surfaces.push(...vectorWatermillSurfaces(doc.environment.watermills));
  if (doc.environment?.landmarks) surfaces.push(...vectorOpenLandmarkSurfaces(doc.environment.landmarks));
  // The open land lies under all else: the ground before a wall runs on under its towers and works.
  surfaces.unshift(...landUseSurfaces(doc));
  surfaces.push(...waterPointSurfaces(doc), ...parkSurfaces(doc));
  if (doc.environment?.landscape)
    for (const surface of vectorLandscapeSurfaces(doc.environment.landscape)) add(surface);
  addFacilityPlinths(doc, terrain, plinth);
  const { castle, castleCurtain, stockade, outposts } = placeCastleWorks({ doc, terrain, placer, finished });
  const { terrainMesh, contours, contourIntervalMeters, cliffHachures } = vectorTerrainMesh({
    doc,
    terrain,
    finished,
    center,
    extent
  });
  settleSurfacesOnRelief({ doc, terrain, roads, groundAt, surfaces, prisms });
  const showCastles = placedShowCastles(doc, terrain, surfaces);
  if (doc.urban && !urban) warnings.push("stale-stages");
  const drawn = new Set(
      surfaces
        .filter(
          s => s.kind === "wall" || s.kind === "bridge" || (s.kind === "building" && s.buildingKind === "landmark")
        )
        .map(s => s.id)
    ),
    // Fabric lines are drawn per record (`<record>~l`), or per line (`<record>~l3`) when the union fails.
    roadOwners = new Set(surfaces.filter(s => s.kind === "road").map(s => s.id.replace(/(~[sl])\d+$/, "$1")));
  const woods = vectorWoods(doc),
    wheat = wheatFurlongs(doc),
    fields = openFields(doc),
    paddies = paddyFurlongs(doc),
    grass = grassland(doc);
  const siteWater = new Map((doc.site?.water ?? []).map(w => [w.id, w]));
  // On level ground the water lies a metre under the land, as in the mesh editor, a harbour's too: its quays stand
  // over it and its ships float on it. A harbour's site water has no surface of its own (its plane stands for it).
  const water = terrain.hasRelief
    ? undefined
    : [...surfaces.filter(s => s.kind === "river"), ...(doc.environment?.harbor ? (doc.site?.water ?? []) : [])].map(
        s => {
          const w = siteWater.get(s.id),
            kind: TownWaterKind = !w || w.riverPathId ? "river" : w.id.startsWith("fmg-coast:") ? "ocean" : "lake";
          return { id: s.id, kind, polygons: s.polygons };
        }
      );
  // The harbour's own water plane, at the same level, stays for picking only.
  if (water?.length) for (const surface of surfaces) if (surface.pieceRole === "harbor-water") surface.hidden3d = true;
  // The Jizo and the small shrines by the streets, on ground the rest leaves free.
  const japaneseFabric = japaneseModelFabric(doc);
  if (japaneseFabric && urban && stage === "housing") {
    const waysides = townWaysides(doc, japaneseFabric, surfaces, { center, extent });
    streetWalls.push(...waysides.models);
    layWaysides(waysides.rings, surfaces, yardTrees);
  }
  // The crosses and shrines by the roads out of a Christian town.
  const crosses = urban && stage === "housing" ? roadsideCrosses(doc, surfaces, { center, extent }) : [];
  layWaysides(
    crosses.map(cross => cross.ring),
    surfaces,
    yardTrees
  );
  // Burgage yards, walls, venelles and yard trees lie on the ground: in the 2D plan they come before every building,
  // or a facility placed before its street block's yards would be drawn under them.
  const ground = surfaces.filter(s => s.featureKind === "burgage");
  if (ground.length) {
    const rest = surfaces.filter(s => s.featureKind !== "burgage"),
      firstBuilding = rest.findIndex(s => s.kind === "building");
    surfaces.splice(0, surfaces.length, ...rest);
    surfaces.splice(firstBuilding < 0 ? surfaces.length : firstBuilding, 0, ...ground);
  }
  const drawnRoads = vectorRoadRibbons(doc, id => roadOwners.has(id));
  // Stone faces only where a road's edge parts from open ground: not against another road, a plinth or a yard
  // terrace, which show their own sides (§5.2.7). Raised footways stand on the streets as prisms of their own.
  const faces = roads ? roads.faces(yardGroundAt, ringCover(prisms.map(p => p.ring))) : [];
  if (roads) prisms.push(...roads.footways, ...roads.squareSteps);
  if (roads) prisms.push(...outsideStairPrisms(roads, pendingStairs, groundAt));
  const shores = vectorRiverShores({ doc, terrain, groundAt, roads: drawnRoads.ribbons, surfaces, frame });
  const baseGround = vectorBaseGround(doc);
  const villageProfile = vectorVillageProfile(doc),
    workshops = japaneseWorkshops(doc, surfaces, groundAt),
    shrines = shrinePrecincts(doc, workshops),
    precinctHalls = templeHallPlans(workshops),
    shopTrees =
      flora && stage === "housing"
        ? shopGardenTrees(
            doc,
            new Set(surfaces.flatMap(s => (s.kind === "building" ? [s.id] : []))),
            flora,
            surfaces.flatMap(s => (s.pieceRole === PRIVY_ROLE ? s.polygons.map(p => p.outer) : []))
          )
        : [],
    precinctTrees = flora ? monasteryTrees(doc, flora) : [],
    gardens = [
      ...yardTrees,
      ...shopTrees,
      ...precinctTrees,
      ...(flora ? templeTrees(doc, workshops) : []),
      ...(flora && stage === "housing" ? churchyardTrees(doc, flora) : [])
    ],
    // The houses must stand before what they leave open is known.
    openTrees =
      flora && urban && stage === "housing"
        ? openGroundTrees({
            doc,
            surfaces,
            paths,
            flora,
            standing: [...(doc.environment?.landscape?.trees ?? []), ...gardens, ...shrines.flatMap(s => s.trees)],
            frame: { center, extent }
          })
        : [],
    townTrees = [...gardens, ...openTrees];
  // A religious house stands on one level floor, which its trees share.
  const floors = new Map(
    terrain.hasRelief
      ? Object.values(doc.environment?.monasteries ?? {}).map(m => [m.id, terrain.foundationAt("", m.precinct)])
      : []
  );
  return {
    water,
    ...(baseGround ? { baseGround } : {}),
    ...(shores ? { shores } : {}),
    // The castle kit draws the castle's own curtain and gate (C6).
    structures: structures.filter(s => drawn.has(s.owner) && !(castle && s.owner === castleCurtain)),
    ...(castle ? { castle } : {}),
    ...(stockade ? { stockade } : {}),
    ...(showCastles.length ? { showCastles } : {}),
    ...(outposts.length ? { castleOutposts: outposts.map(o => o.kit) } : {}),
    wallProfile: vectorWallProfile(doc),
    wallPeriod: doc.context.historicalPeriod,
    ...(villageProfile ? { villageProfile } : {}),
    ...(workshops ? { japaneseWorkshops: workshops } : {}),
    ...(shrines.length ? { shrines } : {}),
    ...(japaneseModelFabric(doc) ? { japaneseModels: true as const } : {}),
    ...(crosses.length
      ? {
          roadsideCrosses: crosses.map(({ ring, ...cross }) => ({
            ...cross,
            // Its steps reach the ground all round.
            elevationMeters: Math.min(...ring.map(groundAt))
          }))
        }
      : {}),
    ...(earthworks.banks.length ? { earthBanks: earthworks.banks.map(bank => raisedBank(bank, groundAt)) } : {}),
    ...(streetWalls.length && japaneseModelFabric(doc)
      ? { streetWalls: streetWalls.map(model => standingWall(model, groundAt)) }
      : {}),
    facilities: {
      aerial: {
        windmills: doc.environment?.landmarks?.windmills ?? [],
        gallows: doc.environment?.landmarks?.gallows ?? [],
        gateInns: doc.environment?.inns ?? [],
        guildHalls: doc.environment?.guilds?.halls ?? [],
        guildYards: doc.environment?.guilds?.yards ?? [],
        storageYards: (doc.environment?.commerce?.yards ?? []).map(y => ({ ...y, mainGoods: [], waterborne: false })),
        quayWarehouses: doc.environment?.commerce?.warehouses ?? []
      },
      watermills: doc.environment?.watermills ?? [],
      ...(doc.environment?.landmarks?.leperHospitals
        ? {
            leperHospitals: doc.environment.landmarks.leperHospitals.map(hospital => ({
              ...hospital,
              yard: leperHospitalYard(hospital)
            }))
          }
        : {}),
      arid:
        vectorAppearanceContext(doc.context.historicalPeriod, doc.site?.descriptor, doc.context.requestedSettings)
          .arid === true
    },
    monasteries: Object.values(doc.environment?.monasteries ?? {}),
    openSpaces: vectorOpenSpaces(doc),
    seasonDescriptor: doc.site?.descriptor,
    ...(wheat.length ? { wheat } : {}),
    ...(fields ? { openFields: fields } : {}),
    ...(paddies.length ? { paddies } : {}),
    ...(grass ? { grassland: grass } : {}),
    ...(woods ? { forest: { ...woods, seed: doc.recipe.seed, climate: townClimate(doc) } } : {}),
    piers: [
      ...(doc.environment?.harbor?.piers ?? []).flatMap(p =>
        p.polygon.outer.length === 4 ? [{ id: p.id, deck: p.polygon.outer, depth: p.depthMeters }] : []
      ),
      ...Object.values(doc.environment?.ferries ?? {}).flatMap(vectorFerryPiers)
    ],
    ferryBoats: Object.values(doc.environment?.ferries ?? {}).map(vectorFerryBoat),
    roads: drawnRoads,
    ...(roads
      ? {
          reliefRoads: {
            surfaceAt: roadSurfaceAt,
            edgeFaces: faces.flatMap(f => f.triangles),
            faces,
            stairs: roads.stairs,
            entrances,
            streets: roads
          }
        }
      : {}),
    revision: doc.revision,
    stage,
    center,
    extentMeters: extent,
    surfaces: [...surfaces, ...precinctHalls],
    paths,
    nodes: nodes.map(n => ({ id: n.id, position: n.position })),
    warnings,
    contours,
    ...(contourIntervalMeters !== undefined ? { contourIntervalMeters } : {}),
    ...(cliffHachures?.length ? { cliffHachures } : {}),
    groundCutouts: [
      ...Object.values(doc.environment?.defenses ?? {}).flatMap(p => p.ditches.flatMap(d => d.region)),
      ...(doc.environment?.harbor?.navigation.water ?? [])
    ],
    landscapeTrees: [...(doc.environment?.landscape?.trees ?? []), ...townTrees, ...shrines.flatMap(s => s.trees)].map(
      tree => ({
        ...tree,
        elevationMeters: floors.get(tree.ownerId) ?? groundAt(tree.point)
      })
    ),
    ...(townTrees.length ? { townTrees } : {}),
    // Wells and the plaza basin as the mesh editor's BV waterworks (P2d-1); cisterns (a curbed ring) and ponds stay
    // surfaces.
    wells: shownWaterPoints(doc).flatMap(w =>
      w.kind === "well" || w.kind === "publicBasin"
        ? [{ id: `urban:water:${w.id}`, point: w.center, kind: w.kind, elevationMeters: groundAt(w.center) }]
        : []
    ),
    terrain: terrainMesh,
    ...(prisms.length ? { prisms } : {}),
    ...(terrain.hasRelief
      ? {
          ground: {
            heightAt: groundAt,
            foundationAt: (ring: readonly Point[]) => terrain.foundationAt("", [...ring]),
            waterAt: (point: Point) => terrain.waterAt(point) ?? groundAt(point) - 1
          }
        }
      : {})
  };
}

/** How far a garden's tree keeps from what stands by the way. */
const WAYSIDE_TREE_METERS = 1.6;

/** Draws the ground of what stands by the way, and takes away the garden trees on it. */
function layWaysides(rings: readonly Point[][], surfaces: VectorRenderSurface[], yardTrees: VectorLandscapeTree[]) {
  if (!rings.length) return;
  surfaces.push(waysideSurface(rings));
  const kept = yardTrees.filter(
    ({ point }) =>
      !rings.some(
        ring => pointInPolygon(point, ring) || nearestOnPolyline(point, [...ring, ring[0]]).dist < WAYSIDE_TREE_METERS
      )
  );
  yardTrees.splice(0, yardTrees.length, ...kept);
}

/** The drawn square: the frame, or the bounds of what a document without a site holds. */
function drawnExtent(doc: VectorCityDocument): { extent: number; center: Point } {
  let extent = doc.frame.extentMeters,
    center: Point = doc.site?.center ?? [0, 0];
  if (
    !doc.site &&
    !doc.environment?.terrain &&
    (Object.keys(doc.paths).length ||
      Object.keys(doc.regions).length ||
      Object.keys(doc.environment?.features ?? {}).length)
  ) {
    let minX = -extent / 2,
      maxX = extent / 2,
      minY = -extent / 2,
      maxY = extent / 2;
    for (const path of Object.values(doc.paths))
      for (const p of pathSurface(path).outer) {
        minX = Math.min(minX, p[0]);
        maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]);
        maxY = Math.max(maxY, p[1]);
      }
    for (const ring of [
      ...Object.values(doc.regions).map(r => r.outer),
      ...Object.values(doc.environment?.features ?? {}).flatMap(f => [
        f.boundary.outer,
        ...f.pieces.map(p => p.polygon.outer)
      ])
    ])
      for (const p of ring) {
        minX = Math.min(minX, p[0]);
        maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]);
        maxY = Math.max(maxY, p[1]);
      }
    center = [(minX + maxX) / 2, (minY + maxY) / 2];
    extent = Math.max(maxX - minX, maxY - minY) * 1.05;
  }
  return { extent, center };
}

/** The town's appearance profile as the mesh editor reads it for its towers and gates: the houses' automatic one. */
function vectorWallProfile(doc: VectorCityDocument): BuildingAppearanceProfile {
  return vectorTownProfile(doc);
}

/** A piece of a wall or hedge on its ground, sloping with it where the piece follows it. */
/** A bank's cross-sections as they stand on the ground. */
const raisedBank = ({ id, sections }: EarthBank, groundAt: (p: Point) => number) => ({
  id,
  sections: sections.map(({ points, heights }) =>
    points.map((p, i): [number, number, number] => [p[0], p[1], groundAt(p) + heights[i]])
  )
});

function standingWall(
  model: JapaneseModel,
  groundAt: (p: Point) => number
): NonNullable<VectorRenderData["streetWalls"]>[number] {
  if (!model.along) return { model, elevationMeters: groundAt(model.center) };
  const [a, b] = model.along,
    [low, high] = [groundAt(a), groundAt(b)],
    slope = (high - low) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
  return {
    model,
    elevationMeters: low + slope * Math.hypot(model.center[0] - a[0], model.center[1] - a[1]),
    ...(slope ? { slope } : {})
  };
}
