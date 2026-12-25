/** What the waterworks read of a burg, its culture, its State and its market. */

import {
  getBurgProductionRecords,
  getGoods,
  getGuildKnowledgeStocks,
  getMarkets,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getCultureModernizationAffinity } from "@/extensions/hostCore";
import type { Burg, CultureType } from "@/extensions/hostTypes";
import { actualUrbanPeople, clamp01 } from "./waterMath";

export function workshopIntensity(burg: Burg): number {
  const records = getBurgProductionRecords(burg);
  if (!records.length) {
    const people = Math.max(1, burg.population ?? 0);
    return clamp01((burg.product ?? 0) / (people * 40));
  }
  let active = 0;
  for (const record of records) {
    if ("units" in record && (record.units ?? 0) > 0) active += 1;
    else if ("dealId" in record) active += 0.5;
  }
  return clamp01(active / 10);
}

export function pigScavengingShare(burg: Burg): number {
  const marketId = burg.market ?? 0;
  if (!marketId) return 0;
  const market = getMarkets().find(m => m.i === marketId);
  if (!market?.goods) return 0;
  const pig = getGoods().find(g => g.name === "Pig");
  if (!pig) return 0;
  const heads = market.goods[pig.i]?.stock ?? 0;
  const people = Math.max(1, actualUrbanPeople(burg, getWorldContext().populationRate, getWorldContext().urbanization));
  return clamp01(heads / (people / 80));
}

export function masonryGuildStock(burgId: number): number {
  return getGuildKnowledgeStocks().find(entry => entry.burgId === burgId && entry.domain === "masonry")?.stock ?? 0;
}

export function cultureTypeForBurg(burg: Burg): CultureType | string | undefined {
  if (burg.type) return burg.type;
  const cultures = getWorldContext().pack.cultures;
  const culture = cultures?.[burg.culture ?? 0];
  return culture?.type;
}

/**
 * Culture.modernizationAffinity (0..1, docs/plan/modern-urban-water-treatment-and-governance.md
 * §11) for the burg's OWN culture — deliberately not `cultureTypeForBurg`'s `burg.type` override
 * (that field is a growth-model type override for a manually-reassigned burg, not a culture
 * identity change; modernization affinity is a trait of the people, not the terrain). Falls back
 * to the Generic prior when the burg has no resolvable culture (getCultureModernizationAffinity's
 * own contract), same as every other legacy-save-safe read of the water system.
 */
export function modernizationAffinityForBurg(burg: Burg): number {
  const culture = getWorldContext().pack.cultures?.[burg.culture ?? 0];
  return getCultureModernizationAffinity(culture ?? {});
}

/**
 * Miasma-theory practice share of the burg's State (State.medicalDoctrine, written by the host
 * only while erroneous knowledge is on). 0 otherwise.
 */
export function miasmaPracticeForBurg(burg: Burg): number {
  return getWorldContext().pack.states?.[burg.state ?? 0]?.medicalDoctrine?.miasma ?? 0;
}

export function ambientTemperatureForBurg(burg: Burg): number {
  const world = getWorldContext();
  const gridCell = world.pack?.cells?.g?.[burg.cell] ?? burg.cell;
  return world.grid?.cells?.temp?.[gridCell] ?? 12;
}
