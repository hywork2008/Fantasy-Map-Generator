import { makeRng } from "@/city-editor/generators/prng";
import type { FortReliefClass, FortTerrainArchetype } from "@/city-editor/types/generationSettings";

/** Default relief class weights per landform (§7.2): hill / upland / mountain. */
const CLASS_WEIGHTS: Readonly<Record<FortTerrainArchetype, [number, number, number]>> = {
  "spur-fort": [20, 55, 25],
  "summit-crag": [10, 45, 45],
  "ridge-crest": [10, 50, 40],
  "mountain-pass": [0, 50, 50],
  "river-bend": [30, 55, 15],
  "escarpment-edge": [25, 50, 25],
  "coastal-headland": [25, 50, 25],
  "lowland-moated": [100, 0, 0],
  "crag-and-tail": [20, 60, 20],
  "cuesta-crest": [0, 40, 60],
  mesa: [20, 60, 20],
  pinnacle: [0, 30, 70]
};

/** The relief class a landform takes: the one asked for, else drawn by the landform's weights. */
export function resolveFortReliefClass(
  seed: string,
  archetype: FortTerrainArchetype,
  asked?: FortReliefClass | "auto"
): FortReliefClass {
  if (archetype === "lowland-moated") return "hill";
  if (asked && asked !== "auto") return asked;
  const weights = CLASS_WEIGHTS[archetype];
  let pick = makeRng(`${seed}:fort-relief-class:${archetype}`)() * (weights[0] + weights[1] + weights[2]);
  for (const [i, cls] of (["hill", "upland", "mountain"] as const).entries()) {
    pick -= weights[i];
    if (pick <= 0) return cls;
  }
  return "upland";
}
