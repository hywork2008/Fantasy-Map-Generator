/**
 * Which dye a dyer takes: red cloth and blue were two things to their buyers, so the share of red follows the wearers'
 * taste (`madderDyeShare`) and not the price of the dye. Madder costs more a bag than woad (Indigo in Japan) for the same
 * cloth in the recipes, and on price alone none was ever used (docs/analytics/madder-fields-20270101.md). Where the dye
 * whose turn it is runs short, the other takes its place.
 */
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import type { Market } from "./marketTypes";
import type { RuralTextileChain } from "./ruralTextileChains";

type GoodName = { readonly i: number; readonly name: string };

/** The bags of a dye the market used in the months counted (clothUse.ts), this one included. */
function getUsedBags(market: Pick<Market, "clothUse">, goodId: number): number {
  const use = market.clothUse?.[goodId];
  return use ? use.past.reduce((sum, units) => sum + units, use.month) : 0;
}

/** Whether red is behind its share of the market's dyeing, so that the next cloth is dyed with madder. */
export function isMadderTurn(market: Pick<Market, "clothUse">, madderId: number, woadId: number): boolean {
  const share = getMarketSettings().madderDyeShare;
  if (!(share > 0)) return false;
  if (share >= 1) return true;
  const madder = getUsedBags(market, madderId);
  return madder * (1 - share) <= getUsedBags(market, woadId) * share;
}

/**
 * The alternatives for a product with those of the dye whose turn it is first, and how many come before the other dye's:
 * these are tried only when none of the first can be made. Alternatives without either dye stay among the first.
 */
export function orderByDyeTurn<T>(
  market: Pick<Market, "clothUse">,
  alternatives: readonly T[],
  goodsOf: (alternative: T) => readonly GoodName[]
): { ordered: readonly T[]; preferred: number } {
  const all = { ordered: alternatives, preferred: alternatives.length };
  if (alternatives.length < 2) return all;
  const goods = alternatives.map(goodsOf);
  const find = (name: string) => goods.flat().find(good => good.name === name);
  const madder = find("Madder");
  const woad = madder && find(goodInRole("Woad"));
  if (!madder || !woad) return all;
  const other = isMadderTurn(market, madder.i, woad.i) ? woad.i : madder.i;
  const first = alternatives.filter((_, index) => !goods[index].some(good => good.i === other));
  const rest = alternatives.filter((_, index) => goods[index].some(good => good.i === other));
  return { ordered: [...first, ...rest], preferred: first.length };
}

/**
 * Swaps, in a list of the homes' routes sorted by cost, the two dyes' routes to the same cloth and product where the
 * dearer dye's turn comes first; every other route keeps its place.
 */
export function putDyeTurnFirst(market: Pick<Market, "clothUse">, chains: RuralTextileChain[]): void {
  const pairs = new Map<string, number[]>();
  for (const [index, chain] of chains.entries()) {
    if (!chain.dye) continue;
    const key = `${chain.input.i}:${chain.cloth.i}:${chain.product.i}`;
    pairs.set(key, [...(pairs.get(key) ?? []), index]);
  }
  for (const places of pairs.values()) {
    const routes = places.map(place => chains[place]);
    const { ordered } = orderByDyeTurn(market, routes, chain => (chain.dye ? [chain.dye] : []));
    for (const [index, place] of places.entries()) chains[place] = ordered[index];
  }
}
