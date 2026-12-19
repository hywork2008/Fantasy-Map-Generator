/**
 * Read-only tap on what a market pays and receives for each good (docs/plan/labor-per-good.md §10.28): the market
 * account records money by channel only, so a good's own gains and losses could not be told apart
 * (docs/analytics/market-cash-20261219.md §3). Headless observation installs it; with no observer the call sites do
 * no extra work.
 */

export interface MarketGoodMoneyEvent {
  readonly marketId: number;
  /** Undefined where the call site does not know the good (the mines' pithead share). */
  readonly goodId?: number;
  readonly channel: string;
  /**
   * Money the market receives for the good (positive) or pays or comes to owe for it (negative), when the good moves:
   * a purchase on credit counts its whole price at once, as the owed part becomes a claim.
   */
  readonly amount: number;
  /** Units of the good that moved with the money; for a take without payment, amount 0. */
  readonly units: number;
}

export type MarketGoodMoneyObserver = (event: MarketGoodMoneyEvent) => void;

let observer: MarketGoodMoneyObserver | null = null;

export function setMarketGoodMoneyObserver(next: MarketGoodMoneyObserver | null): void {
  observer = next;
}

export function observeMarketGoodMoney(event: MarketGoodMoneyEvent): void {
  observer?.(event);
}

/** True while an observer is installed: call sites may skip the work of an event nobody reads. */
export function isMarketGoodMoneyObserved(): boolean {
  return observer !== null;
}
