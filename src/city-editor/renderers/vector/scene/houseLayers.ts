import * as THREE from "three";
import type { BuildingLot } from "@/city-editor/generators/buildingLots.types";
import type { Point } from "@/city-editor/types/primitives";
import { createTownBuildingDetails } from "@/city3d/three/buildingDetails";
import { fortificationPartsAvailable } from "@/city3d/three/fortificationAssets";
import { createTownRegionalHouseLod } from "@/city3d/three/regionalHouseLod";
import { createTownVillageHouses } from "@/city3d/three/villageHouseMeshes";
import { fabricDoorFrontage } from "../fabricDoors";
import { addJapaneseHouses } from "./japaneseLayers";
import type { MassingHouse, SceneBuildings } from "./sceneBuildings";
import type { SceneContext, VectorSceneLayer } from "./sceneContext";
import type { HouseBatch } from "./sceneGeometry";

/** A roadside village's houses and single-storey workshops as the Opus village models. */
export function addVillageHouses(ctx: SceneContext, { villageHouses, villageWorkshops }: SceneBuildings): void {
  const { data, placementQuality, prototypes, layer } = ctx;
  if (villageWorkshops.length)
    layer("village-workshops", [villageWorkshops], () => {
      const houses = createTownVillageHouses(villageWorkshops, prototypes, placementQuality),
        holder = new THREE.Group();
      holder.position.set(-data.center[0], 0, data.center[1]);
      holder.add(houses.group);
      for (const mesh of houses.pickables)
        mesh.userData = {
          ...mesh.userData,
          kind: "building",
          buildingKind: "facility",
          representation: "village-houses"
        };
      return { object: holder, dispose: () => houses.dispose() };
    });
  if (villageHouses.length)
    layer("village-houses", [villageHouses], () => {
      const houses = createTownVillageHouses(villageHouses, prototypes, placementQuality),
        holder = new THREE.Group();
      holder.position.set(-data.center[0], 0, data.center[1]);
      holder.add(houses.group);
      for (const mesh of houses.pickables)
        mesh.userData = {
          ...mesh.userData,
          kind: "building",
          buildingKind: "housing",
          representation: "village-houses"
        };
      return {
        object: holder,
        dispose: () => houses.dispose(),
        resolve: hit => houses.resolve(hit)?.id
      };
    });
}

/**
 * Houses use the mesh editor's walls and roofs and its housing LOD (P2d-7): every lot keeps its massing, and large
 * visible houses take the detailed regional BV house; façade details (doors, windows, timbering) follow the camera too.
 * Each lot's triangles are contiguous, so the same house table as the prism batches maps a hit back to its house id.
 */
function massingHouses(ctx: SceneContext, houses: readonly MassingHouse[]): Omit<VectorSceneLayer, "stamp"> {
  const { data, quality, urbanLod, prototypes } = ctx,
    massingLots = houses.map(house => house.lot),
    massingIds = houses.map(house => house.id),
    massingElevations = houses.map(house => house.elevation),
    massingDoors = houses.map(house => house.door),
    elevation = new Map(massingLots.map((lot, i) => [lot.polygon, massingElevations[i]])),
    foundation = (ring: Point[]) => elevation.get(ring) ?? 0,
    lots = massingLots as unknown as BuildingLot[],
    // Each house turns its door to its fabric entrance (a rear house to its court), not to a fixed side,
    // which faced the plot's wall as often as not.
    doorOf = new Map(lots.map((lot, i) => [lot, massingDoors[i]] as const)),
    frontage = fabricDoorFrontage(lot => doorOf.get(lot)),
    regional = createTownRegionalHouseLod(lots, prototypes, foundation, quality, frontage, urbanLod),
    details = createTownBuildingDetails(lots, foundation, urbanLod, lot => doorOf.get(lot)?.[0]),
    meshes = regional.massing,
    holder = new THREE.Group(),
    ids = [...massingIds];
  holder.add(regional.group, details.group);
  holder.position.set(-data.center[0], 0, data.center[1]);
  for (const mesh of meshes.pickables) {
    const index = mesh.geometry.getAttribute("buildingIndex"),
      houseIds: string[] = [],
      firstTriangles: number[] = [];
    for (let v = 0, last = -1; v < index.count; v += 3) {
      const lot = index.getX(v);
      if (lot === last) continue;
      last = lot;
      houseIds.push(ids[lot]);
      firstTriangles.push(v / 3);
    }
    mesh.userData = {
      ...mesh.userData,
      kind: "building",
      buildingKind: "housing",
      representation: "fabric-massing",
      fabricHouses: {
        ids: houseIds,
        firstTriangles,
        triangles: index.count / 3
      }
    };
    mesh.geometry.computeBoundingSphere();
  }
  return {
    object: holder,
    dispose: () => {
      details.dispose();
      regional.dispose();
    },
    cameraUpdate: (camera, height) => {
      const changed = regional.update(camera, height);
      details.update(camera, height, regional.replaced);
      return {
        changed,
        pending: regional.stats.pending,
        detailedHouses: regional.stats.buildings
      };
    },
    resolve: hit => {
      const site = regional.resolve(hit);
      return site ? ids[site.lotIndex] : undefined;
    }
  };
}

/** The houses of a town: as their Blender-built models where they have any that can be drawn, else from their massing. */
export function addMassingHouses(ctx: SceneContext, houses: readonly MassingHouse[]): void {
  const { urbanLod, layer } = ctx,
    modelled = fortificationPartsAvailable() ? houses.filter(house => house.models) : [],
    plain = modelled.length ? houses.filter(house => !house.models) : houses;
  if (plain.length)
    layer(
      "houses",
      [
        plain.map(house => house.lot),
        plain.map(house => house.id),
        plain.map(house => house.elevation),
        plain.map(house => house.door),
        urbanLod
      ],
      () => massingHouses(ctx, plain)
    );
  if (modelled.length) addJapaneseHouses(ctx, modelled, () => massingHouses(ctx, modelled));
}

/** The houses without massing, as plain prisms. */
export function addHouseBatches(
  { group, disposers, material }: SceneContext,
  houseBatches: ReadonlyMap<string, HouseBatch>
): void {
  for (const [key, batch] of houseBatches) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(batch.positions, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material(batch.color));
    mesh.userData = {
      kind: "building",
      buildingKind: "housing",
      representation: "fabric-houses",
      batch: key,
      fabricHouses: {
        ids: batch.ids,
        firstTriangles: batch.firstTriangles,
        triangles: batch.triangles
      }
    };
    group.add(mesh);
    disposers.push(() => geometry.dispose());
  }
}
