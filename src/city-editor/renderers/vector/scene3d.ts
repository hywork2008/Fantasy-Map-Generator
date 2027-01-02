import type * as THREE from "three";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import type { Forest3dQuality } from "@/city3d/three/forestMeshes";
import { PAINTED_ROLES } from "./groundUseSurfaces";
import type { VectorRenderData } from "./renderDataTypes";
import { layGround } from "./scene/ground";
import { addFerryBoats, addPiers } from "./scene/harborLayers";
import { addHouseBatches, addMassingHouses, addVillageHouses } from "./scene/houseLayers";
import {
  addCastle,
  addCastleOutposts,
  addFacilities,
  addMonasteries,
  addMonasteryGround,
  addRoadsideCrosses,
  addShowCastles,
  addStockade,
  addStreetWalls,
  addWells
} from "./scene/landmarkLayers";
import { addForest, addLandscapeTrees, addOpenFields, addOpenSpaces } from "./scene/landscapeLayers";
import { addObjectMarkers, addObjects } from "./scene/placedModels";
import { addReliefPrisms, addReliefRoads } from "./scene/reliefLayers";
import { createSceneContext, type SceneContext, type VectorSceneOptions } from "./scene/sceneContext";
import { addShores } from "./scene/shoreLayers";
import { addRoads, addStructures } from "./scene/structureLayers";
import { drawSurfaces } from "./scene/surfaceMeshes";

export { VectorSceneLayers } from "./scene/sceneContext";

/** Fills the scene. The layers come before the surfaces, which leave out what a layer's model draws. */
function buildScene(ctx: SceneContext) {
  const laid = layGround(ctx),
    { ground, hasWaterParts, land } = laid;
  addLandscapeTrees(ctx);
  addReliefPrisms(ctx);
  addReliefRoads(ctx);
  addPiers(ctx);
  addFerryBoats(ctx);
  addFacilities(ctx);
  addMonasteries(ctx);
  addMonasteryGround(ctx);
  addCastle(ctx);
  addCastleOutposts(ctx);
  addShowCastles(ctx);
  addStockade(ctx);
  addOpenSpaces(ctx);
  addRoadsideCrosses(ctx);
  const setForestQuality = addForest(ctx, laid);
  const fields = addOpenFields(ctx);
  addShores(ctx);
  addStreetWalls(ctx);
  addWells(ctx);
  addStructures(ctx);
  const roadsDrawn = addRoads(ctx);
  const buildings = drawSurfaces(ctx, {
    roadsDrawn,
    waterDrawn: hasWaterParts,
    landPainted: !!land,
    cropped: fields.roles
  });
  fields.cover();
  addObjects(ctx, buildings);
  addObjectMarkers(ctx, buildings.objectMarkers);
  addVillageHouses(ctx, buildings);
  addMassingHouses(ctx, buildings.massingHouses);
  addHouseBatches(ctx, buildings.houseBatches);
  return { ground, setForestQuality, landPainted: !!land };
}

/**
 * Uses the adopted footprints as the authority, with authored BV models only when their envelope still matches.
 * `quality` is the viewer's model quality (the City Editor's shared preference, High by default, as the mesh
 * editor's 3D view): BV models drawn for the generated city use it. A placement someone set by hand keeps its own.
 */
export function createVectorScene(data: VectorRenderData, options: VectorSceneOptions = {}) {
  const { ctx, layers, dispose } = createSceneContext(data, options);
  try {
    const { ground, setForestQuality, landPainted } = buildScene(ctx);
    // Layers of the previous drawing this one no longer has are released, and measured models no layer baked.
    layers.end();
    layers.cache.dropOffers();
    const { group, warnings, cameraUpdates, houseResolvers } = ctx;
    return {
      group,
      /** The ground: the relief, or the flat land with its water cut out. */
      ground,
      warnings,
      dispose,
      /** Camera-driven detail (house LOD, façade details); true when the view should redraw, `pending` asks for
       * another frame while detailed houses are still being built. */
      updateCamera(camera: THREE.PerspectiveCamera, viewportHeight: number) {
        let changed = false,
          pending = false,
          laid: THREE.Object3D[] = [],
          detailedHouses = 0;
        for (const update of cameraUpdates) {
          const r = update(camera, viewportHeight);
          changed ||= r.changed;
          pending ||= r.pending;
          if (r.laid) laid.push(r.laid);
          detailedHouses += r.detailedHouses ?? 0;
        }
        return { changed, pending, detailedHouses, laid };
      },
      /** Lays at once the models left for later frames; what holds them. */
      finishModels: () => layers.finish(),
      /** Switch the forest's detail in place; true when it changed (the view then redraws). */
      setForestQuality(next: Forest3dQuality) {
        return setForestQuality?.(next) ?? false;
      },
      /** The id of land painted on the ground at a hit, which has no surface of its own to hit. */
      pickLand(hit: THREE.Intersection) {
        if (!landPainted || hit.object !== ground) return undefined;
        const point: [number, number] = [hit.point.x, -hit.point.z];
        return data.surfaces.find(s => PAINTED_ROLES.includes(s.pieceRole ?? "") && containsRegion(s.polygons, point))
          ?.id;
      },
      /** The house id of a hit on a detailed BV house. */
      pickHouse(hit: THREE.Intersection) {
        for (const resolve of houseResolvers) {
          const id = resolve(hit);
          if (id) return id;
        }
      }
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
