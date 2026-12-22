export interface QuarryOperation {
  i: number;
  burgId: number;
  marketId: number;
  quarryWorkers: number;
  stoneRatio: number;
  marbleRatio: number;
  /**
   * 0..1 EWMA of annual construction-technology investment coverage (docs/plan/
   * urban-construction-industry.md §3.4, not yet implemented — Phase 3). Undefined is
   * treated as 0, mirroring MineOperation.toolsInvestmentStock.
   */
  toolsInvestmentStock?: number;
  /**
   * Tonnes of Stone a month its market asks of it, smoothed over about a year: what the crew is hired to cut
   * (docs/plan/bulk-building-materials-1300.md §9, Decision 12A). Undefined before its first month.
   */
  stoneOrder?: number;
  annualOutputTons: { stone?: number; marble?: number };
  /**
   * Price ÷ base value of each good it hires its crew for, by Good id, one entry a production month, the
   * latest last and at most `extractionHiringPriceMonths` long. The annual crew review hires at their mean
   * (`getHiringPriceRatio()`, docs/plan/iron-supply.md §26.11). Undefined is no month yet: the current price.
   */
  priceRatioMonths?: Record<number, number[]>;
  active: boolean;
}
