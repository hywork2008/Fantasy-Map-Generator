export type MarketGoodTotals = Map<number, number>;

/** Market → collection Burg (0 when none exists) → Good → units. */
export type RuralTotalsByMarket = Map<number, Map<number, MarketGoodTotals>>;

/** State → collection Burg (0 when none exists) → Good → monthly units. */
export type FoodTotalsByState = Map<number, Map<number, Map<number, number[]>>>;

export type WoodContribution = { marketId: number; collectionBurgId: number; goodId: number; amount: number };

export type FreshFoodContribution = {
  cellId: number;
  marketId: number;
  collectionBurgId: number;
  goodId: number;
  monthlyUnits: number[];
};

export type RuralProductionIndex = {
  populationSnapshotPeriod: string;
  standard: RuralTotalsByMarket;
  food: Map<number, FoodTotalsByState>;
  woodByCell: Map<number, WoodContribution[]>;
  /** Annual rural building timber by market (RURAL_BUILDING_TIMBER_PER_1000_RESIDENTS_ANNUAL). */
  buildingTimberByMarket: Map<number, number>;
  freshFood: FreshFoodContribution[];
};
