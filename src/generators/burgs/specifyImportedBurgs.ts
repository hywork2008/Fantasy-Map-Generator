import type { WorldContext } from "@/context/worldContext";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Burg } from "@/types/models";
import { rn } from "@/utils";
import { defineEmblem } from "./burgEmblem";
import { computeStrategicContext, defineFeatures } from "./burgFeatures";
import { defineGroup } from "./burgGroups";
import { applyDemographics, definePopulation } from "./burgPopulation";

/** What a file says of a town; the rest is drawn as for any new town. */
export interface ImportedBurgFacts {
  /** In the map's own units (`Burg.population`). */
  readonly population?: number;
  readonly type?: Burg["type"];
  readonly group?: string;
  readonly facilities: Partial<Record<"walls" | "citadel" | "temple" | "plaza" | "shanty", boolean>>;
}

/**
 * People, arms, features and group of imported towns, once the states and the roads are known
 * (docs/plan/geojson-importer.md §6.2). The other towns keep their people and features; a new capital gets the
 * walls and citadel of one, and every group is drawn again, as the ranks by population have changed.
 */
export function specifyImportedBurgs(world: WorldContext, imported: ReadonlyMap<number, ImportedBurgFacts>): void {
  const { pack, options } = world;
  const saturation = Math.max(0.01, generationRequestStore.getState().initialPopulationSaturation / 100);
  const live = pack.burgs.filter(burg => burg.i && !burg.removed);
  for (const burg of live) {
    const facts = imported.get(burg.i as number);
    if (!facts) continue;
    burg.demographics = undefined;
    if (facts.population === undefined) definePopulation(world, burg);
    else {
      // The town can grow past its people by the same room as the map's other towns have.
      burg.population = rn(facts.population, 3);
      applyDemographics(burg, rn(Math.max(facts.population / saturation, 0.01), 3));
    }
  }

  const strategicContext = computeStrategicContext(pack, options.year ?? 0);
  for (const burg of live) {
    const facts = imported.get(burg.i as number);
    if (!facts) {
      if (burg.capital) burg.citadel = burg.walls = 1;
      continue;
    }
    defineEmblem(world, burg);
    if (facts.type) burg.type = facts.type;
    defineFeatures(world, burg, strategicContext);
    for (const [facility, value] of Object.entries(facts.facilities))
      burg[facility as keyof ImportedBurgFacts["facilities"]] = Number(value);
  }

  const populations = live.map(burg => burg.population ?? 0).sort((a, b) => a - b);
  for (const burg of live) {
    const facts = imported.get(burg.i as number);
    if (facts?.group && options.burgs.groups.some(group => group.name === facts.group)) burg.group = facts.group;
    else defineGroup(world, burg, populations);
    if (facts) applyDemographics(burg);
  }
}
