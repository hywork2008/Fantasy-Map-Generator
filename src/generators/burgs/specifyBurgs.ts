import type { WorldContext } from "@/context/worldContext";
import type { WorldState } from "@/types/WorldState";
import { rn } from "@/utils";
import { TIME } from "@/utils/debug";
import { fitTownsToRegionPeople, getEarthRegionPeople } from "../earthRegionPeople";
import { defineEmblem } from "./burgEmblem";
import { computeStrategicContext, defineFeatures } from "./burgFeatures";
import { defineGroup } from "./burgGroups";
import { applyDemographics, definePopulation } from "./burgPopulation";

/** Gives every town its people, arms, features and group, once the states and the roads are known. */
export function specifyBurgs(world: WorldContext, state: WorldState): void {
  const { pack, options } = state;
  TIME && console.time("specifyBurgs");

  const strategicContext = computeStrategicContext(pack, options.year ?? 0);

  // A region with its own town sizes needs every town's people before their features are drawn.
  const fitsTowns = getEarthRegionPeople(world) !== undefined;
  if (fitsTowns) {
    for (const burg of pack.burgs) if (burg.i && !burg.removed && !burg.lock) definePopulation(world, burg);
    fitTownsToRegionPeople(world, (burg, factor) => {
      burg.population = rn((burg.population ?? 0) * factor, 3);
      const capacity = rn((burg.demographics?.capacity ?? 0) * factor, 3);
      delete burg.demographics;
      applyDemographics(burg, capacity);
    });
  }

  pack.burgs.forEach(burg => {
    if (!burg.i || burg.removed || burg.lock) return;
    if (!fitsTowns) definePopulation(world, burg);
    defineEmblem(world, burg);
    defineFeatures(world, burg, strategicContext);
  });

  const populations = pack.burgs
    .filter(b => b.i && !b.removed)
    .map(b => b.population as number)
    .sort((a: number, b: number) => a - b); // ascending

  pack.burgs.forEach(burg => {
    if (!burg.i || burg.removed) return;
    defineGroup(world, burg, populations);
    // Re-apply after group so fort / monastery / etc. get specialised age/sex shares.
    if (!burg.lock) applyDemographics(burg);
  });

  TIME && console.timeEnd("specifyBurgs");
}
