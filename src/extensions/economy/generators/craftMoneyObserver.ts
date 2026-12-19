/**
 * Observation only (docs/analytics): a town workshop's money per good — what a manufacture paid, what a sale to its
 * market brought and what the market paid for consigned goods sold (docs/plan/town-purse-intra-month.md P3).
 * Never read by the simulation.
 */
export type CraftMoneyEvent =
  | {
      kind: "make";
      burgId: number;
      goodId: number;
      /** Units made, after the output bonuses. */
      units: number;
      materialCost: number;
      wages: number;
      /** Washing and mending the empties (craft.reuse). */
      reuse: number;
    }
  | {
      kind: "sale";
      burgId: number;
      goodId: number;
      units: number;
      /** After the market toll. */
      revenue: number;
      /** The domain guild's share of the margin, not paid to the town. */
      guildShare: number;
    }
  | { kind: "consigned"; burgId: number; goodId: number; units: number }
  | {
      kind: "consignmentPay";
      burgId: number;
      goodId: number;
      units: number;
      /** After the market toll. */
      revenue: number;
    };

let observer: ((event: CraftMoneyEvent) => void) | null = null;

export function setCraftMoneyObserver(next: ((event: CraftMoneyEvent) => void) | null): void {
  observer = next;
}

export function observeCraftMoney(event: CraftMoneyEvent): void {
  observer?.(event);
}

export function hasCraftMoneyObserver(): boolean {
  return observer !== null;
}
