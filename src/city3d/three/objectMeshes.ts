import * as THREE from "three";
import { isMarketModel } from "@/buildings/medieval/marketPresentation";
import { placeableObject } from "@/buildings/placeableObjects";
import { placementPose } from "@/buildings/placementContract";
import { placementDefinition, placementFootprint } from "@/buildings/placementModels";
import { OBJECT_VARIANTS } from "@/buildings/siteVariants";
import { objectScale } from "@/city-editor/generators/objectPlacement";
import type { CityElement, Point } from "@/city-editor/types/document";
import { adoptedDefinition } from "@/city3d/adoption";
import { type BvDefinition, type BvPrototypeCache, createBvInstances } from "./bvInstances";

const definitions = new Map<string, BvDefinition>();
function objectDefinition(id: string): BvDefinition {
  let result = definitions.get(id);
  if (!result) {
    result = adoptedDefinition(OBJECT_VARIANTS, `object.${id}`, id);
    definitions.set(id, result);
  }
  return result;
}

const adoptedBounds = new Map<string, THREE.Box3>();
/**
 * The bounds of the model CE draws for a placeable object: the adopted edition, which may differ from the object's
 * first model (the Blender mills, mv-blender-variable-kits.md V1, V2), so the object stands centred on its point.
 */
export function placeableBounds(id: string): THREE.Box3 {
  let bounds = adoptedBounds.get(id);
  if (!bounds) {
    const model = objectDefinition(id).create();
    try {
      bounds = new THREE.Box3().setFromObject(model.group, true);
    } finally {
      model.dispose();
    }
    adoptedBounds.set(id, bounds);
  }
  return bounds;
}

const mirroredDefinitions = new WeakMap<BvDefinition, BvDefinition>();
/** One mirrored definition per model definition, so mirrored instances share their baked prototype. */
function mirrored(definition: BvDefinition): BvDefinition {
  let result = mirroredDefinitions.get(definition);
  if (!result) {
    result = {
      ...definition,
      id: `${definition.id}:mirrored`,
      ...(definition.cacheKey ? { cacheKey: `${definition.cacheKey}:mirrored` } : {}),
      mirrorX: true
    };
    mirroredDefinitions.set(definition, result);
  }
  return result;
}

/** Where the objects stand, each with the model it draws; `plain` is that model before mirroring. */
function townObjectSites(elements: readonly CityElement[], heightAt?: (point: Point) => number) {
  return elements.flatMap(item => {
    if (item.kind !== "object" || !item.point || !item.objectType) return [];
    const placeable = placeableObject(item.objectType);
    if (placeable) {
      const bounds = placeableBounds(placeable.id);
      const scale = objectScale(item.objectScale);
      const center = bounds.getCenter(new THREE.Vector3());
      const matrix = new THREE.Matrix4()
        .compose(
          new THREE.Vector3(item.point[0], heightAt?.(item.point) ?? 0, -item.point[1]),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), item.rotation ?? 0),
          new THREE.Vector3(scale, scale, scale)
        )
        .multiply(new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
      const definition = objectDefinition(placeable.id);
      return [{ id: item.id, definition, plain: definition, matrix }];
    }
    const plain = placementDefinition(item.objectType, item.objectQuality, item.objectPalette, {
      activity: item.objectMarketActivity,
      workhome: item.objectWorkhome
    });
    const authored = placementFootprint(item.objectType, item.objectQuality);
    if (!plain || !authored) return [];
    // A mirrored placement draws the model's mirror image, whose footprint centre lies mirrored too.
    const definition = item.objectMirrored ? mirrored(plain) : plain,
      footprint = item.objectMirrored ? { ...authored, centerX: -authored.centerX } : authored;
    const pose = placementPose(item.point, heightAt?.(item.point) ?? 0, item.rotation ?? 0, footprint);
    const matrix = new THREE.Matrix4()
      .compose(
        new THREE.Vector3(pose.position[0], pose.position[1], pose.position[2]),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pose.rotationY),
        new THREE.Vector3(1, 1, 1)
      )
      .multiply(
        new THREE.Matrix4().makeTranslation(pose.preTranslation[0], pose.preTranslation[1], pose.preTranslation[2])
      );
    return [{ id: item.id, definition, plain, matrix }];
  });
}

/** The same sites with the distant model of those that have one. */
function distantSites(
  sites: ReturnType<typeof townObjectSites>,
  byId: ReadonlyMap<string, CityElement>,
  lod?: boolean
) {
  return lod
    ? sites.flatMap(site => {
        const item = byId.get(site.id)!;
        if (!item.objectType || !isMarketModel(item.objectType)) return [];
        const definition = placementDefinition(item.objectType, item.objectQuality, item.objectPalette, {
          activity: item.objectMarketActivity,
          detail: "distant"
        });
        return definition ? [{ ...site, definition, plain: definition }] : [];
      })
    : [];
}

/** Every model `createTownObjects` draws for these elements, for a caller that bakes them ahead one by one. */
export function townObjectModels(elements: readonly CityElement[], options?: { lod?: boolean }) {
  const sites = townObjectSites(elements),
    far = distantSites(sites, new Map(elements.map(e => [e.id, e])), options?.lod),
    models = new Map<BvDefinition, BvDefinition>();
  for (const { definition, plain } of [...sites, ...far]) models.set(definition, plain);
  return [...models].map(([definition, plain]) => ({ definition, plain }));
}

export function createTownObjects(
  elements: readonly CityElement[],
  heightAt?: (point: Point) => number,
  cache?: BvPrototypeCache,
  options?: { lod?: boolean }
) {
  const sites = townObjectSites(elements, heightAt);
  const layer = createBvInstances(sites, cache);
  layer.group.name = "ce-objects";
  const byId = new Map(elements.map(e => [e.id, e]));
  const farSites = distantSites(sites, byId, options?.lod);
  const far = createBvInstances(farSites, cache);
  if (farSites.length) layer.group.add(far.group);
  far.setVisible(() => false);
  const distant = new Set<string>();
  const position = new THREE.Vector3();
  return {
    ...layer,
    pickables: [...layer.pickables, ...far.pickables],
    resolve(hit: Pick<THREE.Intersection, "object" | "instanceId">) {
      return layer.resolve(hit) ?? far.resolve(hit);
    },
    update(camera: THREE.PerspectiveCamera, viewportHeight: number): boolean {
      if (!farSites.length) return false;
      const projection = (viewportHeight * camera.zoom) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      for (const site of farSites) {
        const item = byId.get(site.id)!;
        position.setFromMatrixPosition(site.matrix);
        const width = placementFootprint(item.objectType!, item.objectQuality)!.halfX * 2;
        const pixels = (width * projection) / Math.max(1, camera.position.distanceTo(position));
        if (pixels < (distant.has(site.id) ? 28 : 20)) distant.add(site.id);
        else distant.delete(site.id);
      }
      const nearChanged = layer.setVisible(site => !distant.has(site.id));
      const farChanged = far.setVisible(site => distant.has(site.id));
      return nearChanged || farChanged;
    },
    dispose() {
      far.dispose();
      layer.dispose();
    }
  };
}
