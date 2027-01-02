/**
 * Observation only (docs/plan/great-famine-mortality.md): what each countryside cell needed of the staple in a month,
 * ate from its own larder and drew from the market, in food-ledger units. The food ledger keeps the market's sums only.
 */
export interface RuralFoodEvent {
  readonly cellId: number;
  readonly marketId: number;
  readonly needed: number;
  readonly fromHousehold: number;
  /** The parish's alms included. */
  readonly fromMarket: number;
  readonly alms: number;
}

export type RuralFoodObserver = (event: RuralFoodEvent) => void;

export let ruralFoodObserver: RuralFoodObserver | null = null;

/** Attaches the observer, or detaches it with null. It must not change the world. */
export function setRuralFoodObserver(observer: RuralFoodObserver | null): void {
  ruralFoodObserver = observer;
}
