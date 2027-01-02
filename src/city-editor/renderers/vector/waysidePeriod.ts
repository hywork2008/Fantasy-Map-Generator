import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";

/** From the Edo period, as far as is attested: the bibs of stone Jizo and the stone foxes before an Inari
 * (docs/plan/ce-meshless-japanese-waysides.md §2). */
export const isEdo = (period: HistoricalPeriod | undefined): boolean =>
  !!period && historicalPeriodIndex(period) >= historicalPeriodIndex("maritimeEra");
