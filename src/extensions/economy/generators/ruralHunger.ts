/**
 * Who goes hungry in the countryside (docs/plan/great-famine-mortality.md §4.2, §4.3).
 *
 * `landPoorFamilyShare` of a cell's families have too little land: about half of England's tenants around 1300 held less
 * than would feed them (Titow 1969). They work for their richer neighbours for `landPoorBoughtShare` of their bread, for
 * a wage that does not rise with the price: past `landPoorBearablePrice` times the usual price they get less, and what
 * they do without stays in the cell's larder. When the larder runs out they are the first to go short. Each half has a
 * body reserve of its own, which host demography reads through hungerDeaths.ts.
 */
import {
  getRuralBodyReserve,
  getRuralPoorBodyReserve,
  setRuralBodyReserve,
  setRuralPoorBodyReserve
} from "@/extensions/economy/context/agriculture";
import { getWorldContext } from "@/extensions/economy/economyContext";
import {
  type RuralHungerProvider,
  registerRuralHungerProvider,
  unregisterRuralHungerProvider
} from "@/generators/hungerDeaths";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getBodyReserveAfterMonth } from "./bodyReserve";

/** Share of their whole need the land-poor cannot get from their neighbours at `dearness` times the usual price. */
export function getLandPoorUnbought(dearness: number): number {
  const { landPoorBoughtShare, landPoorBearablePrice } = getMarketSettings();
  if (!(dearness > landPoorBearablePrice)) return 0;
  return landPoorBoughtShare * (1 - landPoorBearablePrice / dearness);
}

/** What a cell's families with land and without it ate: those with land come first, alms go to those without. */
export function splitRuralMeals(need: number, eaten: number, alms: number): { landed: number; poor: number } {
  const poorNeed = need * getMarketSettings().landPoorFamilyShare;
  const landed = Math.min(need - poorNeed, eaten);
  const poor = Math.min(poorNeed, eaten - landed + alms);
  return { landed: Math.min(need - poorNeed, eaten + alms - poor), poor };
}

/** Settles a month's meals of one cell into the reserves of its two groups. */
export type RuralReserveSettler = (cellId: number, need: number, eaten: number, alms: number, dearth: boolean) => void;

/** Opens the reserves of all cells for a month's settlement; `close` stores them. */
export function openRuralReserves(): { settle: RuralReserveSettler; close: () => void } {
  const count = getWorldContext().pack.cells.i.length;
  const read = (column: Float32Array) => (column.length === count ? column : new Float32Array(count).fill(1));
  const landed = read(getRuralBodyReserve());
  const poor = read(getRuralPoorBodyReserve());
  const { landPoorFamilyShare } = getMarketSettings();
  return {
    settle(cellId, need, eaten, alms, dearth) {
      if (!(need > 0)) return;
      const meals = splitRuralMeals(need, eaten, alms);
      landed[cellId] = getBodyReserveAfterMonth(landed[cellId], need * (1 - landPoorFamilyShare), meals.landed, dearth);
      poor[cellId] = getBodyReserveAfterMonth(poor[cellId], need * landPoorFamilyShare, meals.poor, dearth);
    },
    close() {
      setRuralBodyReserve(landed);
      setRuralPoorBodyReserve(poor);
    }
  };
}

const ruralHunger: RuralHungerProvider = cellId => {
  const { landPoorFamilyShare } = getMarketSettings();
  return [
    { share: 1 - landPoorFamilyShare, bodyReserve: getRuralBodyReserve()[cellId] ?? 1 },
    { share: landPoorFamilyShare, bodyReserve: getRuralPoorBodyReserve()[cellId] ?? 1 }
  ];
};

export function registerRuralHunger(): void {
  registerRuralHungerProvider(ruralHunger);
}

export function unregisterRuralHunger(): void {
  unregisterRuralHungerProvider(ruralHunger);
}
