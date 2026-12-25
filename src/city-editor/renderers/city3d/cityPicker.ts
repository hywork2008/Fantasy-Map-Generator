import * as THREE from "three";
import { terrainRayPoint } from "@/city-editor/generators/freeform/groundPick";
import { firstVisibleHit } from "@/city-editor/renderers/cursorZoom";
import type { Point } from "@/city-editor/types/primitives";
import type { CityLayers } from "./cityLayers";
import type { CityStage } from "./cityStage";

/** Finds what lies under the pointer: a building, or a point of the ground. */
export function createCityPicker({ renderer, camera }: Pick<CityStage, "renderer" | "camera">, layers: CityLayers) {
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const terrainPoint = (ray: THREE.Ray): Point | null => {
    const { terrain } = layers.land;
    return (
      terrain &&
      terrainRayPoint(
        terrain.heightAt,
        {
          origin: [ray.origin.x, -ray.origin.z, ray.origin.y],
          direction: [ray.direction.x, -ray.direction.z, ray.direction.y]
        },
        20000
      )
    );
  };

  /** Aims the ray through the pointer; false while the canvas has no size. */
  const aim = (event: PointerEvent): boolean => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pointerNdc, camera);
    return rect.width > 0 && rect.height > 0;
  };

  return {
    /** The first point of a building or the ground on a ray. */
    surfaceAt(caster: THREE.Raycaster): THREE.Vector3 | null {
      const building = firstVisibleHit(caster.intersectObjects(layers.pickables(), false));
      const point = terrainPoint(caster.ray);
      const { terrain } = layers.land;
      const ground = point && terrain ? new THREE.Vector3(point[0], terrain.heightAt(point), -point[1]) : null;
      if (!building || !ground) return building ?? ground;
      const { origin } = caster.ray;
      return origin.distanceTo(building) < origin.distanceTo(ground) ? building : ground;
    },
    groundPoint: (event: PointerEvent): Point | null => (aim(event) ? terrainPoint(raycaster.ray) : null),
    building(event: PointerEvent): THREE.Intersection | undefined {
      aim(event);
      return raycaster.intersectObjects(layers.pickables(), false)[0];
    }
  };
}
