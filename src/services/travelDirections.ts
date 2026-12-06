/** Browser adapter for the shared, read-only Directions calculator. */
import { worldContext } from "@/context/worldContext";
import { mapSetting } from "@/simulation/mapOptions";
import { computeDirectionsForWorld, type DirectionsOptions, resolveBurgInPack } from "./travelDirectionsCore";

export * from "./travelDirectionsCore";

export function resolveBurg(burgId: number | null | undefined) {
  return resolveBurgInPack(worldContext.pack, burgId);
}

export function computeDirections(
  fromBurgId: number,
  toBurgId: number,
  optionsOrAvoidSea: DirectionsOptions | boolean = false
) {
  return computeDirectionsForWorld(
    {
      pack: worldContext.pack,
      distanceScale: worldContext.distanceScale,
      heightExponent: mapSetting("heightExponent")
    },
    fromBurgId,
    toBurgId,
    optionsOrAvoidSea
  );
}
