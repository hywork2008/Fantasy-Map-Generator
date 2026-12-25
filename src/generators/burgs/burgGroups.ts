import type { WorldContext } from "@/context/worldContext";
import type { Burg } from "@/types/models";
import { ERROR } from "@/utils/debug";
import { MINING_TOWN_GROUP } from "../burgDemographics";
import { applyDemographics } from "./burgPopulation";

export function getDefaultGroups() {
  return [
    {
      name: "capital",
      active: true,
      order: 9,
      features: { capital: true },
      preview: "watabou-city"
    },
    {
      name: "city",
      active: true,
      order: 8,
      percentile: 90,
      min: 5,
      preview: "watabou-city"
    },
    {
      name: "fort",
      active: true,
      features: { citadel: true, walls: false, plaza: false, port: false },
      order: 6,
      max: 1
    },
    {
      name: "monastery",
      active: true,
      features: { temple: true, walls: false, plaza: false, port: false },
      order: 5,
      max: 0.8
    },
    {
      name: "caravanserai",
      active: true,
      features: { port: false, plaza: true },
      order: 4,
      max: 0.8,
      biomeTags: ["desert", "nomadic", "scrub"]
    },
    {
      name: "trading_post",
      active: true,
      order: 3,
      features: { plaza: true },
      max: 0.8,
      biomeTags: ["forest", "wetland", "cold", "mountain"]
    },
    {
      name: MINING_TOWN_GROUP,
      active: true,
      order: 3,
      explicitOnly: true
    },
    {
      name: "village",
      active: true,
      order: 2,
      minZoom: 9.5,
      min: 0.1,
      max: 2,
      preview: "watabou-village"
    },
    {
      name: "hamlet",
      active: true,
      order: 1,
      features: { plaza: false },
      max: 0.1,
      preview: "watabou-village"
    },
    {
      name: "town",
      active: true,
      order: 7,
      isDefault: true,
      preview: "watabou-city"
    }
  ];
}

export function defineGroup(world: WorldContext, burg: Burg, populations: number[]) {
  const { options, pack } = world;
  if (burg.group) {
    // locked burgs, and burgs of a group only given on purpose: don't change group if it still exists
    const group = options.burgs.groups.find(g => g.name === burg.group);
    if (group && (burg.lock || group.explicitOnly)) return;
  }

  const defaultGroup = options.burgs.groups.find(g => g.isDefault);
  if (!defaultGroup) {
    ERROR && console.error("No default group defined");
    return;
  }
  burg.group = defaultGroup.name;

  for (const group of options.burgs.groups) {
    if (!group.active || group.explicitOnly) continue;

    if (group.min) {
      const isFit = (burg.population as number) >= group.min;
      if (!isFit) continue;
    }

    if (group.max) {
      const isFit = (burg.population as number) <= group.max;
      if (!isFit) continue;
    }

    if (group.features) {
      const isFit = Object.entries(group.features as Record<string, boolean>).every(
        ([feature, value]) => Boolean(burg[feature as keyof Burg]) === value
      );
      if (!isFit) continue;
    }

    if (group.biomes) {
      const isFit = group.biomes.includes(pack.cells.biomeCode[burg.cell]);
      if (!isFit) continue;
    }

    if (group.biomeTags?.length) {
      const code = pack.cells.biomeCode[burg.cell];
      const tags = world.biomesData.tags?.[code] ?? [];
      const isFit = group.biomeTags.some(t => tags.includes(t as (typeof tags)[number]));
      if (!isFit) continue;
    }

    if (group.percentile) {
      const index = populations.indexOf(burg.population as number);
      const isFit = index >= Math.floor((populations.length * group.percentile) / 100);
      if (!isFit) continue;
    }

    burg.group = group.name; // apply fitting group
    return;
  }
}

/**
 * Adds a default group to the map's groups when the map has none of that name (a map saved before the group
 * existed, or whose groups were edited). Returns false when the defaults have no such group.
 */
export function ensureDefaultGroup(world: WorldContext, name: string): boolean {
  const { options } = world;
  if (options.burgs.groups.some(group => group.name === name)) return true;
  const group = getDefaultGroups().find(candidate => candidate.name === name);
  if (!group) return false;
  options.burgs.groups.push(structuredClone(group));
  return true;
}

export function changeGroup(world: WorldContext, burg: Burg, group?: string | null) {
  const { pack } = world;
  if (group) {
    burg.group = group;
    // Explicit group assignment (e.g. burg editor): rebuild age/sex from the new profile.
    // Auto reassignment paths omit `group` so simulated demographics stay intact.
    applyDemographics(burg);
  } else {
    const validBurgs = pack.burgs.filter(b => b.i && !b.removed);
    const populations = validBurgs.map(b => b.population as number).sort((a, b) => a - b);
    defineGroup(world, burg, populations);
  }
}
