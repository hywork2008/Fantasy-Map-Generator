/** A shelf-stable recipe that may absorb one cell's fresh-food harvest. */
export type CellFoodPreservationPath = {
  outputGoodId: number;
  /** Raw fresh-food units consumed for one unit of the preserved output. */
  inputPerOutput: number;
};

export type CellFreshFoodInput = {
  sourceGoodId: number;
  harvestedUnits: number;
  householdDemandUnits: number;
  /** Limits direct fresh consumption where only households at the source can safely receive it. */
  maxFreshHouseholdShare?: number;
  /** Shelf-stable reserve drawn only when the staple-food system reports a local food emergency. */
  emergencyReserveDemandUnits: number;
  preservationLaborPerUnit: number;
  /** Shelf-stable output used only to restore the source cell's food reserve. */
  reservePath: CellFoodPreservationPath | null;
  /** Commercial output sold only after the local reserve is complete. */
  commercialPath: CellFoodPreservationPath | null;
  /** Confirmed demand for the commercial output, expressed in output units. */
  exportDemandUnits: number;
  /**
   * A second commercial output sold before `commercialPath` takes the rest, such as the vintage's
   * raisins ahead of its wine (docs/plan/raisin-trade.md §3.1).
   */
  marketDriedPath?: CellFoodPreservationPath | null;
  /** Confirmed demand for `marketDriedPath`, in output units. */
  marketDriedDemandUnits?: number;
  /** A missing physical preservation supply is the only permitted source of fresh-food spoilage. */
  preservationSuppliesAvailable: boolean;
  /**
   * The residents' own everyday eating of `reservePath`'s output this month (farm cheese), in output
   * units, made before the famine reserve (docs/plan/dairy-supply-use.md §3.2). Absent = none.
   */
  ownPreservedDemandUnits?: number;
  /**
   * The residents' own drinking of `commercialPath`'s output from their harvest (the vintners' wine), in output units,
   * made before anything is made for the market (docs/plan/wine-buyers.md §3.1). Absent = none.
   */
  ownDrinkDemandUnits?: number;
};

/** Sparse, persisted reserves: values are raw-fresh equivalents keyed by source Good id. */
export type CellFoodReserve = Record<number, number>;

export type CellFreshFoodOutcome = {
  sourceGoodId: number;
  producedUnits: number;
  eatenFreshUnits: number;
  reserveInputUnits: number;
  /** Shelf-stable food output held in the source cell's private reserve, not Market stock. */
  reserveOutputUnits: number;
  exportOutputUnits: number;
  /** Output of `marketDriedPath` for the market. */
  marketDriedOutputUnits: number;
  /** Fresh input those units used. */
  marketDriedInputUnits: number;
  spoiledForMissingSuppliesUnits: number;
  /** `reservePath` output the residents ate this month from their own harvest. */
  ownPreservedEatenUnits?: number;
  /** `commercialPath` output the residents drink from their own harvest, outside the market. */
  ownDrunkUnits?: number;
};

export type CellFoodRescuePlan = {
  outcomes: CellFreshFoodOutcome[];
  nextReserve: CellFoodReserve;
  processingLaborUsed: number;
};
