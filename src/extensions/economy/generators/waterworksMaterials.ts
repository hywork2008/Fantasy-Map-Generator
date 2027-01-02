/**
 * The stone and timber a dam or a levee takes a year from its market, paid by its State
 * (docs/plan/river-levee-and-flood-damage.md §7). Stone is too heavy to be carried between markets, and a country without
 * a quarry built its weirs and banks of stakes, brushwood and earth: timber of the same volume stands in for the stone the
 * market lacks.
 */
import { getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { consumeNamed, findGood } from "./chemMedCommon";
import { recordUnfilledOrder } from "./clothUse";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import { customerBuyPrice } from "./marketPricing";

/** Beams of Timber of the volume of a tonne of Stone. */
export const TIMBER_BEAMS_PER_STONE_TONNE = GOOD_MEASURES.Stone.liters / GOOD_MEASURES.Timber.liters;

/** Draws a year's materials and returns the share of the work they cover, 0 to 1. */
export function drawWaterworksMaterials(
  marketId: number,
  stateId: number,
  need: { readonly stoneTonnes: number; readonly timberBeams: number }
): number {
  const stone = consumeNamed(marketId, "Stone", need.stoneTonnes, stateId);
  const beams = need.timberBeams + Math.max(0, need.stoneTonnes - stone) * TIMBER_BEAMS_PER_STONE_TONNE;
  const timber = consumeNamed(marketId, "Timber", beams, stateId);
  const market = getMarkets().find(entry => entry.i === marketId);
  const good = findGood("Timber");
  const lacking = beams - timber;
  // What the State had the money for and the shelf did not hold is the market's need too: the sawyers cut to it.
  if (market && good && lacking > 0.01) {
    const price = customerBuyPrice(market.goods[good.i]?.price || good.value);
    const treasury = Math.max(0, getWorldContext().pack.states[stateId]?.treasury ?? 0);
    recordUnfilledOrder(market, good.i, Math.min(lacking, treasury / price));
  }
  return Math.max(0, Math.min(1, timber / beams));
}
