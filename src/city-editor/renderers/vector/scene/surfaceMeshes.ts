import * as THREE from "three";
import { streetHouseKind } from "@/buildings/medieval/streetHouses";
import { polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { LAND_Y } from "@/city3d/core/waterGeometry";
import { createTownCranes, createTownHarborCargo } from "@/city3d/three/craneMeshes";
import { createTownShips } from "@/city3d/three/shipMeshes";
import { PAINTED_ROLES } from "../groundUseSurfaces";
import type { VectorRenderSurface } from "../renderDataTypes";
import { streetHouseSideNeighbours } from "../streetHouseSides";
import { surfaceTiles } from "../surfaceTiles";
import { projectTerrainGeometry } from "../terrainGeometry";
import { villageWorkshop3d } from "../villageHouses";
import { WAYSIDE_ROLE } from "../waysides";
import { isRaisedBank } from "./bankLayers";
import { drawsStreetWalls, STREET_WALL_ROLES } from "./japaneseLayers";
import { placeBuildingModel, type SideNeighbours } from "./placedModels";
import { createSceneBuildings, type SceneBuildings } from "./sceneBuildings";
import { groundOffsetUnits, RELIEF_LIFT_METERS, type SceneContext } from "./sceneContext";
import { appendHousePrism, elevatedGeometry, shape } from "./sceneGeometry";

/** House prisms are batched by tile, so a pick ray rejects most houses by bounding sphere. */
const HOUSE_TILE_METERS = 128;
/** The pick envelope's height over a village workshop: its single storey and roof. */
const VILLAGE_WORKSHOP_MARKER_METERS = 6;

/** Whether the layers' models replace a feature's plan surface. */
function isReplacedByModel({ bvOwners, bvKinds }: SceneContext, surface: VectorRenderSurface): boolean {
  if (surface.kind !== "feature") return false;
  // Cemetery parts are the open-space models; the ground and paths stay.
  if (surface.featureKind === "landscape" && /^cemetery-/.test(surface.pieceRole ?? ""))
    return bvKinds.has("cemetery") && !["cemetery-ground", "cemetery-access"].includes(surface.pieceRole!);
  if (surface.id === "environment:forest") return bvKinds.has("forest");
  if (surface.featureKind === "monastery") return bvKinds.has("monastery") && surface.heightMeters > 0;
  if (surface.featureKind === "castle") return bvKinds.has("castle") && surface.heightMeters > 0;
  if (surface.featureKind === "stockade") return bvKinds.has("stockade") && surface.heightMeters > 0;
  if (!bvOwners.has(surface.id) && ![...bvOwners].some(id => surface.id.startsWith(`${id}:`))) return false;
  // Sails, hubs and pillars belong to the model; mounds, yards and courts stay as its ground. The gallows stand on the
  // grass of their common, with no ground of their own.
  return surface.heightMeters > 0 || /sail|^windmill-(post|tower)$|^gallows-mound$/.test(surface.pieceRole ?? "");
}

/** Whether another part of the scene already draws the surface. */
function isDrawnElsewhere(ctx: SceneContext, surface: VectorRenderSurface): boolean {
  const { data, massed } = ctx;
  if (isReplacedByModel(ctx, surface)) return true;
  if (surface.pieceRole === "pier" && data.piers?.some(p => p.id === surface.id) && !data.terrain) return true;
  if (surface.pieceRole === "landscape-tree" || (surface.pieceRole === "bv-well" && data.wells?.length)) return true;
  if (surface.pieceRole && STREET_WALL_ROLES.has(surface.pieceRole) && drawsStreetWalls(data)) return true;
  if (surface.pieceRole === WAYSIDE_ROLE && data.roadsideCrosses?.length) return true;
  if (isRaisedBank(surface, data)) return true;
  if (surface.kind === "wall" && surface.pieceRole === "water-gate-2d") return true;
  if ((surface.kind === "wall" || surface.kind === "bridge") && massed.has(surface.id)) return true;
  // A show castle is a model of its own.
  if (surface.kind === "building" && ctx.bvOwners.has(surface.id)) return true;
  // A placed landmark is drawn as its structure massing (P9k-3).
  if (surface.kind === "building" && surface.buildingKind === "landmark" && massed.has(surface.id)) return true;
  return false;
}

/** Takes the houses of a housing surface; false for any other surface. */
function collectHouses(ctx: SceneContext, surface: VectorRenderSurface, buildings: SceneBuildings): boolean {
  const { data, datum } = ctx;
  if (!surface.houses) return false;
  // A roadside village's buildings take the Opus village models (ce-meshless-roadside-burgage-village.md V4).
  if (surface.houses?.village) {
    const { ids, elevationsMeters, village } = surface.houses;
    village.forEach((house, i) => {
      buildings.villageHouses.push({
        id: ids[i],
        spec: house.spec,
        center: house.center,
        angle: house.angle,
        elevation: elevationsMeters[i] - datum
      });
    });
    return true;
  }
  if (surface.houses.massing && surface.houses.massing.length === surface.houses.ids.length) {
    const { ids, elevationsMeters, massing, appearance, doors, japanese } = surface.houses;
    surface.polygons.forEach((polygon, i) => {
      if (Math.abs(polygonArea(polygon.outer)) < 1e-8) return;
      buildings.massingHouses.push({
        id: ids[i],
        lot: {
          polygon: polygon.outer.map(p => [p[0], p[1]] as Point),
          massing: massing[i],
          appearance: appearance?.[i]
        },
        elevation: elevationsMeters[i] - datum,
        door: doors?.[i],
        models: japanese?.[i] && [{ ...japanese[i], id: ids[i], elevation: elevationsMeters[i] - datum }]
      });
    });
    return true;
  }
  const { ids, heightsMeters, elevationsMeters } = surface.houses;
  surface.polygons.forEach((polygon, i) => {
    if (Math.abs(polygonArea(polygon.outer)) < 1e-8) return;
    // Tiles keep each mesh small, so a pick ray rejects most houses by bounding sphere.
    const [x, y] = polygon.outer[0],
      key = `${surface.color}:${heightsMeters[i]}:${Math.floor(x / HOUSE_TILE_METERS)},${Math.floor(y / HOUSE_TILE_METERS)}`;
    let batch = buildings.houseBatches.get(key);
    if (!batch) {
      batch = {
        positions: [],
        ids: [],
        firstTriangles: [],
        triangles: 0,
        color: surface.color
      };
      buildings.houseBatches.set(key, batch);
    }
    const bottom = elevationsMeters[i] - datum;
    appendHousePrism(batch, ids[i], polygon, bottom, bottom + heightsMeters[i], data.center);
  });
  return true;
}

/** Draws a harbour's ship, crane or cargo pile; false for any other surface. */
function addHarborModel(ctx: SceneContext, surface: VectorRenderSurface): boolean {
  const { data, datum, quality, group, disposers, prototypes } = ctx;
  if (!surface.harborShip && !surface.harborCrane && !surface.harborPile) return false;
  const ship = surface.harborShip,
    crane = surface.harborCrane,
    pile = surface.harborPile;
  const point = ship?.point ?? crane?.point ?? pile!.point;
  const model = ship
    ? createTownShips([{ ...ship, point: [0, 0] }], () => 0, quality)
    : crane
      ? createTownCranes([{ ...crane, point: [0, 0] }], () => -LAND_Y, prototypes, quality)
      : createTownHarborCargo([{ ...pile!, point: [0, 0] }], () => -LAND_Y, prototypes);
  const wrapper = new THREE.Group();
  wrapper.position.set(point[0] - data.center[0], surface.elevationMeters - datum, -point[1] + data.center[1]);
  wrapper.userData = {
    id: surface.id,
    kind: "feature",
    featureKind: "harbor",
    pieceRole: surface.pieceRole,
    representation: "bv-harbor",
    ...(ship ? { shipState: { ...ship.state }, lengthMeters: ship.length } : {})
  };
  wrapper.add(model.group);
  group.add(wrapper);
  disposers.push(() => model.dispose());
  return true;
}

/** Takes a village's workshop: a single-storey building of its own, not the town's two-storey street house (V7). */
function collectVillageWorkshop(ctx: SceneContext, surface: VectorRenderSurface, buildings: SceneBuildings): boolean {
  const { data, datum } = ctx;
  const p = surface.placement;
  const street = p && data.villageProfile && surface.kind === "building" ? streetHouseKind(p.modelId) : undefined;
  if (!p || !street || !surface.polygons.length) return false;
  const ring = surface.polygons[0].outer.map(q => [q[0], q[1]] as Point),
    house = villageWorkshop3d(
      ring,
      polygonCentroid(ring),
      p.facingDegrees,
      street === "rear-works",
      data.villageProfile!
    ),
    elevation = surface.elevationMeters - datum;
  buildings.villageWorkshops.push({
    id: p.id,
    spec: house.spec,
    center: house.center,
    angle: house.angle,
    elevation
  });
  buildings.objectMarkers.push({
    id: p.id,
    modelId: p.modelId,
    position: house.center,
    angle: house.angle,
    elevation,
    width: house.spec.length,
    depth: house.spec.width,
    height: VILLAGE_WORKSHOP_MARKER_METERS
  });
  return true;
}

/** Takes a workshop, temple or shrine of a town in the Japanese style: one of its houses, not a European model. */
function collectJapaneseWorkshop(ctx: SceneContext, surface: VectorRenderSurface, buildings: SceneBuildings): boolean {
  const p = surface.placement,
    house = p && surface.kind === "building" ? ctx.data.japaneseWorkshops?.get(p.id) : undefined;
  if (!p || !house || !surface.polygons.length) return false;
  const { model, precinct = [], massing, appearance } = house,
    elevation = surface.elevationMeters - ctx.datum;
  buildings.massingHouses.push({
    id: p.id,
    lot: { polygon: surface.polygons[0].outer.map(q => [q[0], q[1]] as Point), massing, appearance },
    elevation,
    door: undefined,
    models: model && [
      { ...model, id: p.id, elevation },
      ...precinct.map(piece => ({ ...piece.model, id: p.id, elevation: piece.elevationMeters - ctx.datum }))
    ]
  });
  return true;
}

/** Draws the surface itself, on its own level or over the ground. A `hidden` one is only a pick target. */
function addSurfaceMeshes(
  ctx: SceneContext,
  surface: VectorRenderSurface,
  hidden: boolean,
  /** Whether the open fields are drawn in its place: it stays a mesh of its own, for them to hide. */
  cropped: boolean
): void {
  const { data, datum, group, disposers, material, groundMaterial, waterMaterial } = ctx;
  for (const [polygonIndex, polygon] of surface.polygons.entries()) {
    if (Math.abs(polygonArea(polygon.outer)) < 1e-8) continue;
    const geometry = surfaceGeometry(ctx, surface, polygon, polygonIndex);
    // Ground surfaces on relief are drawn over the ground by depth offset, not lifted off it.
    const onGround = !!(surface.heightAt && data.ground && surface.heightMeters === 0),
      // Water lies on its own level over its bed, not on the ground: the ground's large depth offset, which grows
      // with distance and at low angles, would draw it over the bridges above it and the buildings before it.
      water = surface.kind === "river" || surface.pieceRole === "harbor-water";
    const lift = surface.elevations
        ? 0
        : surface.elevationMeters -
          (surface.heightAt ? 0 : datum) +
          (surface.heightAt && data.ground ? RELIEF_LIFT_METERS : 0),
      units = groundOffsetUnits(surface.elevationMeters),
      // Ground of the same kind is drawn together; the surface's own mesh is then only a pick target.
      covered =
        !hidden &&
        !cropped &&
        !!ctx.ground?.add(surface, polygon.outer, geometry, lift, onGround ? { factor: units / 2, units } : undefined);
    const mesh = new THREE.Mesh(
      geometry,
      water && onGround
        ? waterMaterial(surface.color)
        : onGround
          ? groundMaterial(surface.color, surface.elevationMeters)
          : material(surface.color)
    );
    // Hidden meshes are not drawn or exported, but the pick ray still finds them.
    if (hidden || covered) mesh.visible = false;
    mesh.position.y = lift;
    mesh.userData = {
      id: surface.id,
      kind: surface.kind,
      representation: "footprint",
      featureKind: surface.featureKind,
      pieceRole: surface.pieceRole
    };
    group.add(mesh);
    disposers.push(() => geometry.dispose());
  }
}

function surfaceGeometry(
  { data, datum }: SceneContext,
  surface: VectorRenderSurface,
  polygon: VectorRenderSurface["polygons"][number],
  polygonIndex: number
): THREE.BufferGeometry {
  let geometry: THREE.BufferGeometry = surface.elevations
    ? elevatedGeometry(polygon, surface.elevations[polygonIndex], data.center, datum)
    : surface.heightMeters > 0
      ? new THREE.ExtrudeGeometry(shape(polygon, data.center), {
          depth: surface.heightMeters,
          bevelEnabled: false,
          curveSegments: 1
        })
      : new THREE.ShapeGeometry(
          (surface.heightAt ? surfaceTiles(polygon) : [polygon]).map(part => shape(part, data.center))
        );
  if (!surface.elevations) geometry.rotateX(-Math.PI / 2);
  if (surface.heightAt) {
    const original = geometry;
    try {
      geometry = projectTerrainGeometry(
        original,
        p => surface.heightAt!([p[0] + data.center[0], p[1] + data.center[1]]) - datum,
        // Close to the ground lattice, so a field's chords do not dip under the ground between its vertices.
        Math.max(2, data.extentMeters / 256)
      );
    } finally {
      original.dispose();
    }
  }
  return geometry;
}

/**
 * Draws the plan surfaces that no layer draws, and gathers their buildings. The roads and the flat site's water have
 * meshes of their own when `roadsDrawn` and `waterDrawn`; their outlines stay as hidden pick targets. Open land that is
 * `landPainted` on the ground has none. The fields' own layers draw the `cropped` roles.
 */
export function drawSurfaces(
  ctx: SceneContext,
  {
    roadsDrawn,
    waterDrawn,
    landPainted,
    cropped
  }: { roadsDrawn: boolean; waterDrawn: boolean; landPainted: boolean; cropped: ReadonlySet<string> }
): SceneBuildings {
  const { data, warnings } = ctx;
  const buildings = createSceneBuildings();
  const sideNeighbours: SideNeighbours = data.villageProfile ? [] : streetHouseSideNeighbours(data.surfaces);
  for (const surface of data.surfaces) {
    if (isDrawnElsewhere(ctx, surface) || (landPainted && PAINTED_ROLES.includes(surface.pieceRole ?? ""))) continue;
    if (collectHouses(ctx, surface, buildings)) continue;
    if (addHarborModel(ctx, surface)) continue;
    if (collectVillageWorkshop(ctx, surface, buildings)) continue;
    if (collectJapaneseWorkshop(ctx, surface, buildings)) continue;
    const p = surface.placement;
    if (p && surface.kind === "building" && !surface.provisional)
      if (placeBuildingModel(ctx, surface, p, buildings, sideNeighbours)) continue;
    if (p && (surface.kind === "building" || surface.provisional)) warnings.push(`massing:${p.id}`);
    const hidden =
      (roadsDrawn && surface.kind === "road") || (waterDrawn && surface.kind === "river") || !!surface.hidden3d;
    addSurfaceMeshes(ctx, surface, hidden, cropped.has(surface.pieceRole ?? ""));
  }
  for (const mesh of ctx.ground?.meshes() ?? []) {
    ctx.group.add(mesh);
    ctx.disposers.push(() => mesh.geometry.dispose());
  }
  return buildings;
}
