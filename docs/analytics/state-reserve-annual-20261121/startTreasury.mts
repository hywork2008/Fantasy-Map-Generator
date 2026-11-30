/**
 * Start-treasury trial (docs/analytics/state-reserve-annual-20261121.md): on a map not yet advanced, keeps
 * `share` of each State's treasury and gives the rest to its households, split by the State's town and
 * rural population, as a new map's start (economyStartMode.ts `withReserveScaledTreasury`) would.
 * Town shares go to its towns' ledgers by population; rural shares to the markets whose centre is in the
 * State, by their rural households' wealth.
 */
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getBurgMarketLedgers, getMarkets } from "../../../src/extensions/economy/context/trade";

export function moveStartTreasury(share: number): number {
  if (!(share >= 0 && share < 1)) return 0;
  const { pack } = getWorldContext();
  const burgs = pack.burgs as { i?: number; removed?: boolean; state?: number; population?: number }[];
  let moved = 0;
  for (const state of pack.states as { i?: number; removed?: boolean; treasury?: number; urban?: number; rural?: number }[]) {
    if (!state?.i || state.removed || !state.treasury) continue;
    const take = state.treasury * (1 - share);
    const ledgers = getBurgMarketLedgers().filter(l => burgs[l.burgId]?.state === state.i);
    const markets = getMarkets().filter(m => burgs[m.centerBurgId]?.state === state.i && m.foodLedger);
    const townPop = ledgers.reduce((s, l) => s + (burgs[l.burgId]?.population ?? 0), 0);
    const ruralWealth = markets.reduce((s, m) => s + (m.foodLedger!.ruralHouseholdWealth ?? 0), 0);
    const urban = state.urban ?? 0;
    const rural = state.rural ?? 0;
    const townShare = townPop > 0 ? (ruralWealth > 0 ? urban / Math.max(1e-9, urban + rural) : 1) : 0;
    if (townPop <= 0 && ruralWealth <= 0) continue;
    for (const l of ledgers) l.householdWealth = (l.householdWealth ?? 0) + (take * townShare * (burgs[l.burgId]?.population ?? 0)) / townPop;
    for (const m of markets)
      m.foodLedger!.ruralHouseholdWealth = (m.foodLedger!.ruralHouseholdWealth ?? 0) + (take * (1 - townShare) * (m.foodLedger!.ruralHouseholdWealth ?? 0)) / ruralWealth;
    state.treasury -= take;
    moved += take;
  }
  return moved;
}
