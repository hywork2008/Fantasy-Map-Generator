import * as THREE from "three";
import { createFerryNachen } from "@/buildings/ships/ferryNachen";
import { createReactionFerry } from "@/buildings/ships/reactionFerry";
import { createRopeFerry } from "@/buildings/ships/ropeFerry";
import { LAND_Y, WATER_Y } from "@/city3d/core/waterGeometry";
import { createTownPiers } from "@/city3d/three/pierMeshes";
import type { SceneContext } from "./sceneContext";

/** The harbour's timber piers on a flat site. */
export function addPiers(ctx: SceneContext): void {
  const { data, datum, layer } = ctx;
  if (data.piers?.length && !data.terrain)
    layer("piers", [data.piers], () => {
      const piers = createTownPiers(
          data.piers!,
          () => WATER_Y,
          () => LAND_Y
        ),
        holder = new THREE.Group();
      holder.position.set(-data.center[0], -datum - LAND_Y, data.center[1]);
      holder.userData = {
        kind: "feature",
        featureKind: "harbor",
        representation: "bv-pier"
      };
      holder.add(piers.group);
      return { object: holder, dispose: () => piers.dispose() };
    });
}

/** Each ferry's boat moored at its town jetty (P9g-3): the rope, reaction or rowed ferry models. */
export function addFerryBoats(ctx: SceneContext): void {
  const { data, datum, quality, layer } = ctx;
  if (data.ferryBoats?.length && !data.terrain)
    layer("ferry-boats", [data.ferryBoats, quality], () => {
      const holder = new THREE.Group(),
        models = data.ferryBoats!.map(boat => {
          const tier = quality === "low" ? "low" : "high",
            model =
              boat.kind === "rope"
                ? createRopeFerry(tier)
                : boat.kind === "reaction"
                  ? createReactionFerry(tier)
                  : createFerryNachen(tier);
          model.group.position.set(boat.point[0], WATER_Y, -boat.point[1]);
          model.group.rotation.y = Math.atan2(boat.across[1], boat.across[0]);
          model.group.userData = {
            id: boat.id,
            kind: "feature",
            featureKind: "ferry",
            representation: "bv-ferry-boat"
          };
          holder.add(model.group);
          return model;
        });
      holder.position.set(-data.center[0], -datum - LAND_Y, data.center[1]);
      holder.userData = { kind: "feature", featureKind: "ferry", representation: "bv-ferry-boat" };
      return {
        object: holder,
        dispose: () => {
          for (const m of models) m.dispose();
        }
      };
    });
}
