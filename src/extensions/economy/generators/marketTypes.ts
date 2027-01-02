import type { ClayPitLedger } from "./clayPits";
import type { ReturnedCaskDrink } from "./foodLots";
import type { ForestGlasshouseLedger } from "./forestGlasshouseLedger";
import type { ForestTarKilnLedger } from "./forestTarKilnLedger";
import type { DietFormsRecord, TownDietForms } from "./grainDietForms";
import type { HearthAshLedger } from "./hearthAshLedger";
import type { MonthlyMillingRecord } from "./millCapacity";
import type { ContainerCirculation } from "./returnableContainers";
import type { RuralTextileProduction } from "./ruralTextileProductionTypes";
import type { StapleCropInventory } from "./stapleCropInventoryTypes";
import type { TownHaulageMonth } from "./townHaulageLedger";
import type { VillageKilnLedger } from "./villageKilns";

export interface Market {
  /**
   * Running monthly use of the exported by-products and the staple return goods by good id, with
   * last month's snapshot and its net staple shipment out (byproductExport.ts).
   */
  byproductUse?: Record<number, { intake: number; stock: number; shipped: number; use?: number; inflow?: number }>;
  /**
   * Goods drawn from the market by recipes (town workshops, rural weaving) since the last price pass, by good
   * id; the pass prices from it and starts it again (docs/plan/raw-good-processing-demand.md).
   */
  rawProcessingUse?: Record<number, number>;
  /** Share of what its households last asked of a good, and found in stock, that they paid for (payableDemand.ts). */
  payableShares?: Record<number, number>;
  /** Each cloth's use since the last price pass and in up to twelve months before it, by good id (clothUse.ts). */
  clothUse?: Record<number, { month: number; past: number[] }>;
  /**
   * Ore and ingots the inter-market trade took from this market since the last price pass, by good
   * id; the pass counts them in the good's demand and starts it again (docs/plan/iron-supply.md §16.5 option J).
   */
  mineralExports?: Record<number, number>;
  /** A month's mean of those exports over up to a year, and the months in it, by good id (mineralExportMean.ts). */
  mineralExportMeans?: Record<number, [mean: number, months: number]>;
  /**
   * Last raw-good pricing's demand by Good, a month's stock; caps what the market buys from the farms
   * (docs/plan/rural-goods-farmgate-payment.md §3.3).
   */
  rawGoodDemand?: Record<number, number>;
  /**
   * Last pricing's terms by Good for the rural goods bought from the farms: [fixed cost, markup, monthly
   * demand]. The farms are paid the price these give with the bought lots in stock, the new crop's price
   * (docs/plan/rural-goods-farmgate-payment.md §3.1).
   */
  ruralPriceTerms?: Record<number, [number, number, number]>;
  /** Rural goods left with the farms this cycle over the purchase cap, by Good (same plan §3.3). */
  unsoldRuralGoods?: Record<number, number>;
  /** Wool lots shipped off the map from this port last cycle (docs/plan/sheep-target-setting.md §21). */
  woolExportShipped?: number;
  /** Wool lots settled in coin/silver above the barter return room last cycle (sheep-target-setting.md §22). */
  woolExportCoinShipped?: number;
  /**
   * Lots merchants ordered this month from the market's towns for short markets elsewhere, by Good,
   * made on top of the towns' own caps next cycle (docs/plan/merchant-production-orders.md).
   */
  merchantOrderLots?: Record<number, number>;
  /**
   * Garden flax the farm families hold, bundles: pulled in summer, spun and woven when the work is
   * free, up to a year's garden crop (docs/plan/garden-flax-hemp.md §3.1). Never market stock.
   */
  gardenFlaxStock?: number;
  /**
   * Wool the farm families keep from their own clip for their homes' clothes and blankets, lots: up
   * to a year's need, never sold to the market nor bought back (docs/plan/wool-export.md §6).
   */
  homeWoolStock?: number;
  /** Cheese the farm families laid by for the months without milk, lots: what the market did not buy (homeCheese.ts). */
  homeCheeseStock?: number;
  /**
   * The factor on the market's sheep target, moved once a year by its wool price over value
   * (woolHerdBalance.ts, docs/plan/wool-closed-market.md §2.1). Undefined reads as 1.
   */
  woolHerdFactor?: number;
  /** The market's wool price over value, the last twelve months, for `woolHerdFactor`. */
  woolHerdPriceRatios?: number[];
  /** Actual Salt recipe inputs since the last salt settlement; persisted, never a second stock. */
  saltProcessingInputBags?: number;
  /** Latest cash-funded Salt wholesale unit cost including freight. */
  saltLandedUnitCost?: number;
  /** Prior interval's actual processing inputs, used only as a replenishment forecast. */
  saltProcessingForecastBags?: number;
  /**
   * Diagnostics of the month's Salt wholesale order, counted once per market however many works it
   * tries: the bags ordered (need and reserve), made for it, left unmade for want of the buyer's cash
   * and credit while capacity remained, and the cash and credit it had when it first ordered. `needBags`
   * is the month's priced need (people, herds, processing) the Salt price is set from.
   */
  saltOrderLimit?: {
    needBags: number;
    orderedBags: number;
    filledBags: number;
    buyerCashBags: number;
    cash: number;
    credit: number;
  };
  /** What the market's towns had carried and sold them, by month (townHaulageLedger.ts). */
  townHaulage?: TownHaulageMonth[];
  /** Town hearth ash bought for the market and its monthly Ash use (hearthAsh.ts). */
  hearthAshLedger?: HearthAshLedger;
  /** The market's forest glasshouses and its monthly Glass draw (forestGlasshouses.ts). */
  forestGlasshouses?: ForestGlasshouseLedger;
  /** The market's pine-forest tar kilns and its monthly Tar draw (forestTarKilns.ts). */
  forestTarKilns?: ForestTarKilnLedger;
  /** The clay the market's farms dug to order this month (clayPits.ts). */
  clayPits?: ClayPitLedger;
  /** The ware the market's village kilns fired this month for its farms and its towns (villageKilns.ts). */
  villageKilns?: VillageKilnLedger;
  i: number;
  centerBurgId: number;
  color: string;
  name?: string;
  managerCharacterId?: number;
  /** Two merchants competing with the market manager across this market's burgs. */
  rivalCharacterIds?: number[];
  goods: Record<
    number,
    {
      stock: number;
      price: number;
      /**
       * Manufactured goods only: this cycle's average local ingredient cost (the same figure
       * `initializeMarketPrices()` used to price the good), persisted so guild-margin accounting
       * (guildTreasury.ts) can credit a domain guild for its actual value-added rather than gross
       * sale revenue. Undefined for raw/gathered goods, which have no recipe cost to subtract.
       */
      costBasis?: number;
    }
  >;
  /**
   * Finished weapons' stock by age in whole months (index 12 = a year or older), per good id. Kept
   * by armsTheft.ts so a stock nobody buys can be stolen; old stock is sold or stolen first.
   */
  weaponStockAge?: Record<number, number[]>;
  foodLedger?: FoodLedger;
  /** Working capital of the market manager's merchant company; separate from Burg/State treasury. */
  marketTreasury?: MarketTreasury;
  /** 0..1 funding condition of ordinary stalls, warehouse, docks, and route administration. */
  maintenanceCondition?: number;
  /** Merchant export-warehouse security from 0 (unsafe) to 100 (secure). Seeded at 50; no effects yet. */
  warehouseSecurity?: number;
  /** Merchant export-warehouse sanitation from 0 (unsanitary) to 100 (sanitary). Seeded at 50; no effects yet. */
  warehouseSanitation?: number;
  /**
   * Decaying gauge of recent caravan cargo (units) delivered here, updated in `Caravans.tick()`.
   * Drives the `"trade"` LaborMarket occupation's demand (docs/plan/urban-employment-demand.md §3.3/§5.1-6).
   */
  caravanArrivalVolume?: number;
  /**
   * Farm tool stock, 0..1: the share of the tools its cultivated land needs that the farms hold, an
   * EWMA of each year's purchase coverage. Adds field labour where short (agriculturalLandUse.ts).
   * Undefined (a new map, a save before the tool stock, a market made later) is a full stock
   * (getFarmToolStock, docs/plan/iron-distribution.md §5 J-1.4).
   */
  agTechStock?: number;
  /**
   * The farms' Tools this year so far, [sets asked, sets bought], from their monthly purchases
   * (settleIronwareBuyers); the yearly settlement turns it into the farm tool stock and clears it.
   */
  farmToolsYear?: [number, number];
  /**
   * Town tool stock, 0..1: the share of the craftsmen's tools the town holds, an EWMA of each year's share of its Tools
   * it could buy. Adds craft labour and slows the guilds' technique gain where short (townToolStock.ts). Undefined is a
   * full stock (docs/plan/iron-distribution.md §5 J-1.10 option F-town).
   */
  townToolStock?: number;
  /** The town's Tools this year so far, [sets asked, sets bought] (settleIronwareBuyers); settled into townToolStock. */
  townToolsYear?: [number, number];
  /**
   * 0..1 saturating EWMA of annual Phosphate Fertilizer purchase coverage across this market's
   * cultivated land. Separate account/stock from agTechStock (Tools). Feeds yieldPerArea in
   * agriculturalLandUse.ts. Undefined (pre-slice saves, or a market with no cultivated land yet)
   * is treated as 0. See docs/plan/phosphate-fertilizer-vertical-slice.md §3.8.
   */
  fertilizerStock?: number;
  /**
   * 0..1 saturating EWMA of annual Nitrogen Fertilizer purchase coverage across this market's
   * cultivated land. Separate account/stock from agTechStock (Tools) and fertilizerStock
   * (Phosphate Fertilizer). Feeds yieldPerArea in agriculturalLandUse.ts. Undefined (pre-slice
   * saves, or a market with no cultivated land yet) is treated as 0.
   * See docs/plan/synthetic-ammonia-vertical-slice.md §3.7.
   */
  nitrogenFertilizerStock?: number;
  /**
   * 0..1 saturating EWMA of annual Potash purchase coverage across this market's cultivated
   * land. Separate account/stock from agTechStock (Tools), fertilizerStock (Phosphate
   * Fertilizer), and nitrogenFertilizerStock — three independent stocks sharing a market's
   * treasury. Feeds yieldPerArea in agriculturalLandUse.ts. Undefined (pre-slice saves, or a
   * market with no cultivated land yet) is treated as 0.
   * See docs/plan/fallow-reduction-fertilizer-rotation.md §4.
   */
  potashFertilizerStock?: number;
  /**
   * 0..1 saturating EWMA of this market's electricity-demand coverage from PowerStation
   * generationCapacity. Not a market inventory Good — no unit, price, or recipe. Before powerGrid
   * is adopted in the owning State only same-market PowerStation capacity counts; once adopted,
   * capacity is pooled and shared across the whole State's markets by population. Undefined
   * (pre-slice saves, or a market with no population) is treated as 0.
   * See docs/plan/electric-power-and-telegraph.md §3.10.
   */
  electricityStock?: number;
  /** Household clothing demand and consumption, separate from wholesale market intake. */
  textileLedger?: TextileLedger;
  /** Bedding replacements are independent of wardrobe replacements. */
  blanketLedger?: TextileLedger;
  /** Current-cycle household work, paid fiber and self-supply; no market inventory mirror. */
  ruralTextileProduction?: RuralTextileProduction;
  /** Household fuel use and cold-climate technical knowledge for this market territory. */
  heatingLedger?: HeatingLedger;
  /** Rural woodcutting for own fuel and for sale (docs/plan/farm-labour-calibration.md §19). */
  woodSupply?: WoodSupplyLedger;
  /** Rural peat cutting for hearths and for sale (docs/plan/saltworks-fuel-procurement.md F2). */
  peatSupply?: {
    monthKey: number;
    potential: number;
    ruralFuelPeat: number;
    marketPeat: number;
    stockAfterSupply: number;
    smoothedDraw: number;
    /** The draw smoothed over a year, for `peatCutPlan` yearlyAverage (docs/plan/peat-cut-plan.md). */
    yearlyDraw?: number;
  };
  /**
   * Fresh Meat the slaughtered offtake gave and the towns bought, in kg, this simulation year and
   * the share sold in the last complete one (docs/plan/livestock-meat-sales.md §3.3).
   */
  meatSales?: { year: number; producedKg: number; soldKg: number; lastSoldShare?: number };
  /** Physical intake, household use, processing and spoilage for dairy, vine, and ale goods. */
  foodProcessingLedger?: FoodProcessingLedger;
  /**
   * The milk the market's people are used to, litres a person a year: a slow average of the milk its
   * own herds give (docs/plan/dairy-demand.md §3.1). Undefined until first set, on older saves too.
   */
  dairyTraditionLitersPerHead?: number;
  /** Meat eaten this month, kg; folded into `meatKilogramsPerHeadYear` with the dairy tradition. */
  meatKilogramsThisCycle?: number;
  /** Milk and cheese eaten here since the start, as litres of milk, at the last tradition update. */
  dairyEatenLitersMark?: number;
  /** A slow yearly average of the meat a person here eats, kg, for the animal-food cap (docs/plan/dairy-demand.md §3.3). */
  meatKilogramsPerHeadYear?: number;
  /** Returnable containers remain in circulation; recipe inputs only cover loss and repair. */
  returnableContainerLedger?: ReturnableContainerLedger;
  /**
   * Consecutive months its rural purse per head stayed below the dissolve share of the median
   * market's (docs/plan/market-founding-viability.md §3.2). Absent when above it.
   */
  lowRuralWealthMonths?: number;
  /** Winding down to be dissolved: no new trade is booked with it (market-founding-viability.md §3.2). */
  dissolving?: boolean;
}

export interface TextileLedger {
  /** Exact settlement-time buyer records (runtime-only, omitted from saves); endpoint rounding in summary fields is separate. */
  settlementDiagnostics?: {
    buyers: {
      burgId: number | null;
      rural: boolean;
      /** The steady replacement need of the month. */
      need: number;
      /** What the buyer set out to buy: `need`, and for a town with a thin set the part it buys back (heldTextiles.ts). */
      wanted: number;
      supplied: number;
      marketSupplied: number;
      marketPaid: number;
      remainingBudget: number;
      priorityAllocatedBudget: number;
      unmet: number;
      priorityGap: number;
      budgetGap: number;
      stockGap: number;
      allocationOrRoundingGap: number;
      noPricedRouteGap: number;
      /** Overlapping observed constraints, separate from the non-overlapping gap partition. */
      constraints: ("priority" | "budget" | "stock" | "noPricedRoute" | "allocationOrRounding")[];
    }[];
  };
  /** Paid household purchases this cycle; optional for older saves. */
  householdSpending?: number;
  cumulativeHouseholdSpending?: number;
  urbanConsumption?: number;
  ruralConsumption?: number;
  ruralHomeProduction?: number;
  commissionDeliveries?: number;
  cumulativeCommissionDeliveries?: number;
  cumulativeRuralHomeProduction?: number;
  /** Real residents served by this market, divided into 1,000-person population lots. */
  populationLots: number;
  /** Temperature-derived multiplier for outerwear and replacement needs. */
  climateMultiplier: number;
  /** Full-year replacement demand: 1,000-person wardrobe lots or 100-blanket lots. */
  annualDemand: number;
  /** This production cycle's household demand. */
  monthlyDemand: number;
  /** Product lots removed from market stock by households this cycle. */
  householdConsumption: number;
  /** Household demand that stock or purchasing power could not meet this cycle. */
  unmetDemand: number;
  /** Cumulative household consumption since market creation or map generation. */
  cumulativeHouseholdConsumption: number;
  /** Cumulative unmet household demand since market creation or map generation. */
  cumulativeUnmetDemand: number;
}

/**
 * Market-territory heating ledger. Fuel quantities are normalized market-Good units;
 * the three knowledge stocks are 0..1 saturating adoption measures.
 */
export interface HeatingLedger {
  /** Population served, in 1,000-person lots. */
  populationLots: number;
  /** Current month’s population-weighted outdoor temperature, including seasonal offset. */
  effectiveTemperature: number;
  /** Fuel heat required before stock availability is considered. */
  heatingDemand: number;
  /** Wood is the preferred household fuel. */
  woodConsumption: number;
  /** Coal fills the part of the heating requirement Wood cannot cover. */
  coalConsumption: number;
  /** Heating requirement that neither fuel could satisfy. */
  unmetHeating: number;
  /** 0..1 household coal-smoke exposure; feeds the burg health-pressure calculation. */
  coalSmokeExposure: number;
  /** Accumulates months with meaningful cold exposure and decays slowly outside cold conditions. */
  coldExposureMonths: number;
  /** Managed-forestry knowledge; improves regrowth around this market territory. */
  forestryKnowledge: number;
  /** Stove/hearth and fuel-management knowledge; reduces fuel needed for a given heat output. */
  heatingTechnology: number;
  /** Building-envelope knowledge; reduces household heat loss. */
  insulationTechnology: number;
  /** Calendar year in which the three knowledge stocks were last advanced. */
  lastKnowledgeYear?: number;
  cumulativeWoodConsumption: number;
  cumulativeCoalConsumption: number;
  cumulativeUnmetHeating: number;
  /** Part of woodConsumption that rural households cut themselves and never reached the market. */
  selfSuppliedWood?: number;
  /** What town households paid for their Wood and Coal this month. */
  urbanFuelSpending?: number;
}

/**
 * Monthly rural Wood supply of one market territory. Rural households cut their own fuel first;
 * only what the market draws down is cut for sale, so unsold Wood stays standing.
 */
export interface WoodSupplyLedger {
  /** Simulation year*12+month the monthly figures below belong to. */
  monthKey: number;
  /** Rural household fuel (heating and cooking) this month. */
  ruralFuelDemand: number;
  /** Timber rural households need this month to repair and rebuild houses, barns and fences. */
  ruralBuildingDemand?: number;
  /** Wood rural households cut or took from clearance for their own fuel and building this month. */
  ruralFuelWood: number;
  /** Wood cut or taken from clearance and delivered to market stock this month. */
  marketWood: number;
  /** Clearance timber nobody needed this month, burned where it fell. */
  clearanceBurned: number;
  /** Market stock right after this month's rural delivery; the next month measures the draw from it. */
  stockAfterSupply: number;
  /** Smoothed monthly draw on the market's Wood stock (consumption and net exports). */
  smoothedDraw: number;
}

export type FoodProcessingGoodLedger = {
  /** Quantity entering this market's retail pool; intake is not a retail sale. */
  marketIntake: number;
  /** Quantity purchased by households from this market. */
  householdConsumption: number;
  /** Source-cell fresh food already eaten by households during the current production cycle. */
  localHouseholdConsumptionThisCycle: number;
  /** Quantity taken as a recipe input by a local processor. */
  processingConsumption: number;
  /** Quantity discarded after its shelf-life window. */
  spoilage: number;
  /** Quantity received at another market, not merely booked for export. */
  deliveredExport: number;
  /** Household demand that could not be met this cycle. */
  unmetDemand: number;
  /** What the households took of a brewed drink in the last month: brewed and drunk within it, it leaves no stock to price. */
  lastMonthDrawn?: number;
  /** Harvest the market's own cells took in and handled, all cycles (docs/plan/grape-season-and-wine-country.md). */
  cellHarvest?: number;
  /** The same in the current production cycle. */
  cellHarvestThisCycle?: number;
  /** Wine only: wine the towns' households paid for in each of the last 12 production cycles, oldest first. */
  townBoughtMonths?: number[];
  /** Beer only: ordinary household demand before unsafe-water substitution is applied. */
  baselineHouseholdDemand?: number;
  /** Beer only: demand added because drinking water is unsafe or insecure. */
  waterSafetyDemand?: number;
  /** Beer only: weighted 0..1 drinking-water risk behind waterSafetyDemand. */
  drinkingWaterRisk?: number;
};

export type FoodProcessingLedger = Partial<
  Record<
    | "Milk"
    | "Cheese"
    | "Grapes"
    | "Raisins"
    | "Wine"
    | "Beer"
    | "Sake"
    | "Apples"
    | "Pears"
    | "Cider"
    | "Perry"
    | "Honey"
    | "Mead"
    | "Soap"
    | "Castile Soap",
    FoodProcessingGoodLedger
  >
>;

export type ReturnableContainerLedger = {
  /** Filled cider, perry and mead lots and their repairs/returns; absent in older saves. */
  orchardCasks?: Partial<
    Record<
      ReturnedCaskDrink,
      {
        inService: number;
        returns: number;
        replacement: number;
      }
    >
  >;
  /** Filled 200 L wine casks currently outside the cooper's empty-cask pool. */
  wineCasksInService: number;
  /** Casks returned after Wine is consumed locally. */
  cumulativeWineCaskReturns: number;
  /** New casks/repair material consumed through the Wine recipe. */
  cumulativeWineCaskReplacement: number;
  /** Filled ale lots (1,000 L tuns) currently outside the cooper's empty-cask pool. */
  beerCasksInService: number;
  /** Casks returned after Beer is consumed locally. */
  cumulativeBeerCaskReturns: number;
  /** New casks/repair material consumed through the Beer recipe. */
  cumulativeBeerCaskReplacement: number;
  /** Empties, filled lots and their trips by container; absent until the market first fills one. */
  circulation?: ContainerCirculation;
};

/**
 * A market's claims (docs/plan/economy/advance-time-economy-pipeline.md §4.4), one record per market. A field is
 * absent until the market first holds that claim; `ruralGrain` reads as 0 when absent. Saves from before this record
 * held the same claims as separate MarketTreasury fields (`ruralGrainPayable`, `saltPayables`, …); economy/archiveMigrations.ts moves
 * them in on load.
 */
export interface MarketClaims {
  /** Unpaid farmgate grain owed to the farms when the cash ran short. */
  ruralGrain?: number;
  /** The parishes' tithe grain within `ruralGrain`, repaid to the parish purse (lordsDues.ts). */
  titheGrain?: number;
  /** The land tax grain within `ruralGrain`, repaid to the lords of the land (lordsDues.ts). */
  landTaxGrain?: number;
  /** Hay bought at the cut on credit, repaid to the farms as the Fodder sells (Simulation settings `hayPayment`). */
  ruralHay?: number;
  /**
   * Rural goods (wool, honey, fibres, ...) bought from the farms on credit when the cash ran short,
   * repaid after the grain (docs/plan/rural-goods-farmgate-payment.md §3.1).
   */
  ruralGoods?: number;
  /** Consigned goods that have sold and are not yet paid for, by Burg then Good, as [units, worth]. */
  craft?: Record<number, Record<number, [number, number]>>;
  /** Salt bought on credit from saltworks, by saltworks id (docs/plan/salt-supply-calibration.md §3.2). */
  salt?: Record<string, number>;
  /** Unpaid purchases of arrived inter-market cargo, by creditor (exporting) market id (merchant capital §5.1). */
  trade?: Record<string, number>;
  /**
   * Household drink and food the town households took on account and still owe this market, by town (burg id): repaid
   * first from their purse above its buffer in the following months (docs/plan/labor-per-good.md §10.33).
   */
  townGoods?: Record<string, number>;
  /**
   * The part of `trade` owed for merchant grain shipments (grainArbitrage.ts), by creditor market id; repaid from
   * the grain sales (docs/plan/grain-price-integration.md §10.6).
   */
  grainTrade?: Record<string, number>;
  /** Livestock salt the rural households took on account and still owe this market (salt-supply-calibration.md §3.9). */
  ruralSaltReceivable?: number;
  /**
   * Household drink and food the farm families took on account and still owe this market (docs/plan/labor-per-good.md
   * §10.32): repaid first from their town goods budget in the following months.
   */
  ruralGoodsReceivable?: number;
}

export interface MarketTreasury {
  /** Liquid purchasing power used to pay rural Grain producers. Written only through accounts.ts. */
  readonly balance: number;
  /** What the market owes and is owed; read and written only through marketClaims.ts (§4.4 of the settlement plan). */
  claims?: MarketClaims;
  /** Farmgate cost of the harvest bought in each calendar month, last seen (index 0 = January; harvestCashReserve.ts). */
  farmgateCostByMonth?: number[];
  /** Lots of the Fodder stock that are the farms' hay, sold for them on credit: its proceeds go to them. */
  ruralHayConsignedLots?: number;
  /**
   * Town goods held on consignment, by Good then Burg, as [units, worth at the consignment price]
   * (Simulation settings `craftSalePayment`, docs/plan/market-goods-settlement.md §2.2).
   */
  craftConsigned?: Record<number, Record<number, [number, number]>>;
  /**
   * Merchant company working capital for inter-market trade (export warehouse booking).
   * Soft ledger: not full B2B settlement between markets.
   */
  tradeWorkingCapital?: number;
  /**
   * Capital currently locked in export staging lots and in-transit cargo. With
   * `fmg-long-distance-trade` on it is the cost already paid for that cargo (not cash), otherwise
   * a reservation inside `tradeWorkingCapital`.
   */
  tradeCapitalLocked?: number;
  /** True once `tradeCapitalLocked` is held as paid cost basis (docs/plan/long-distance-merchant-reach-capital.md §5.1). */
  tradeCapitalPaid?: boolean;
  /**
   * Cash this market has put up for cargo bought on escrow terms and still on the way: taken
   * out of `balance` at booking, paid to the seller on arrival, returned if the cargo never comes
   * (docs/plan/long-distance-merchant-reach-capital.md §12).
   */
  tradeEscrow?: number;
  /**
   * Who put up the house's trading capital, and what it needs, with `fmg-long-distance-trade` on
   * (docs/plan/long-distance-merchant-reach-capital.md §5.2, commenda).
   */
  tradeCapitalAccount?: TradeCapitalAccount;
}

export interface TradeCapitalAccount {
  /** Principal the market itself has in the house (its cash, or the capital of an older save). */
  marketPrincipal: number;
  /** Principal of investing characters, by character id. */
  characterPrincipal: Record<string, number>;
  /** Capital bookings asked for and could not get since the last monthly settlement. */
  shortfall: number;
  /** Last month's shortfall, open to investors this month. */
  wanted: number;
  /** Capital committed to bookings since the last monthly settlement. */
  bookedThisMonth: number;
  /**
   * Average monthly demand on the capital over about the last year (bookings plus refused
   * bookings), and the months recorded so far.
   */
  demandMonthly: number;
  demandMonths: number;
}

/**
 * How the importer pays for a booking (§12): `escrow` puts the price up at booking and pays it on
 * arrival; `openAccount` pays on arrival from cash, owing what it lacks, while the expected price
 * is kept out of the market's monthly payout.
 */
export type TradePaymentTerms = "escrow" | "openAccount";

export interface FoodLedger {
  /**
   * Since the last dues settlement: [rural cash income, grain harvest value] (lordsDues.ts). Kept only
   * while rent or the harvest tithe is on.
   */
  lordsDuesAccrual?: [number, number];
  /** Latest actual settlement in food-ledger units; diagnostic only, never an input to allocation. */
  monthlyConsumption?: {
    month: number;
    ruralNeed: number;
    ruralSupplied: number;
    ruralFromHousehold: number;
    ruralFromMarket: number;
    ruralPaid: number;
    /** What the parish clergy paid from their alms for country people who could not buy their grain. */
    ruralAlms?: number;
    /** Units the countryside went without for want of money, alms taken off (great-famine-mortality.md §4.2). */
    ruralBudgetGap?: number;
    urbanNeed: number;
    urbanSupplied: number;
    urbanPaid: number;
    urbanBudgetGap: number;
    urbanStockGap: number;
    /** What the towns' treasuries paid to sell grain cheap in a dearth (docs/plan/grain-price-integration.md §10.7). */
    townRelief?: number;
    /** What the parish clergy paid from their alms for townspeople who could not buy their grain (§10.9). */
    churchAlms?: number;
    lodgerNeed: number;
    lodgerSupplied: number;
    lodgerPaid: number;
    /** Staple wains the towns ate as Flour, inside urbanSupplied (docs/plan/town-flour-share.md §3). */
    urbanFlour?: number;
    /** The form the staple was eaten in, a record only (docs/plan/grain-milling-methods.md §4.7). */
    dietForms?: DietFormsRecord;
    /** The same for each town of the market, lodgers left out (grain-milling-methods.md P2). */
    dietByBurg?: Record<number, TownDietForms>;
  };
  /** The month's milling at the market's mills, a record only (docs/plan/grain-milling-methods.md §4.6). */
  monthlyMilling?: MonthlyMillingRecord;
  /** Current quarter's Grain physically sold by rural households into this Market. */
  foodProduced: number;
  /** Total rural staple requirement this quarter, including food met from household stores. */
  ruralNeed: number;
  urbanNeed: number;
  exportable: number;
  importNeed: number;
  targetStock: number;
  /** Food that reached this market after route spoilage and security losses. */
  satisfiedImport: number;
  /** Additional urban carrying capacity in population points supported by those imports. */
  importCapacityBonus: number;
  /** Staple food (Grain) stock 0-3 months old. Newest bucket; production/imports land here. */
  foodStockAge0: number;
  /** Staple food stock 3-6 months old. */
  foodStockAge1: number;
  /** Staple food stock 6-9 months old. */
  foodStockAge2: number;
  /**
   * Staple food 9+ months old, carried past the next harvest (docs/plan/grain-storage-life.md §3.1).
   * Oldest bucket; consumed first and spoils fastest. Missing on older saves = 0.
   */
  foodStockAge3?: number;
  /** Weighted-average farmgate unit cost of foodStockAge0. */
  foodStockAge0UnitCost: number;
  /** Weighted-average farmgate unit cost of foodStockAge1. */
  foodStockAge1UnitCost: number;
  /** Weighted-average farmgate unit cost of foodStockAge2. */
  foodStockAge2UnitCost: number;
  foodStockAge3UnitCost?: number;
  /** Staple food lost to pests and decay at the last quarterly ageing, overflow included. */
  storageSpoiled?: number;
  /**
   * Stock the market keeps back from export: its demand until the next harvest restocks it,
   * from `offeredIntakeByMonth` (docs/plan/grain-storage-life.md §3.5). Missing = three months.
   */
  exportReserve?: number;
  /**
   * Part of `exportable` the market's own brewers will draw over the import horizon: neither the
   * eaters' stock nor grain to sell to another market (docs/plan/urban-craft-staffing.md §10.9).
   */
  brewingReserve?: number;
  /**
   * Yearly grain the market's brewers draw from the granary, set at the last quarterly purchase. The
   * staple price counts it with the eaters; grain sent to other markets is not counted, or an
   * exporting market priced its own glut at the ceiling (docs/plan/staple-price-harvest-coverage.md §7).
   */
  brewingGrainDemand?: number;
  /**
   * Field harvest of the market's cells in each calendar month over the last year (index 0 = January),
   * with the year's weather, and the same at normal weather. Their ratio is the harvest the staple
   * price weighs against a normal one (docs/plan/staple-price-harvest-coverage.md §10).
   */
  harvestByMonth?: number[];
  normalHarvestByMonth?: number[];
  /**
   * Grain traders and players brought in less what they took out since the harvest; it counts in the
   * staple price's harvest coverage and fades as the next harvest comes in
   * (docs/plan/grain-price-integration.md §9.1).
   */
  tradedGrainNet?: number;
  /**
   * What the market's townspeople, lodgers and farm families paid for its grain in each calendar month
   * of the last year; -1 for months not yet seen (docs/plan/grain-price-integration.md §10.8).
   */
  grainSalesByMonth?: number[];
  /**
   * The parish's alms kept from its tithe (docs/plan/grain-price-integration.md §10.9), by the month
   * they were set aside (12 slots): still in the parish purse, spent only on townspeople's grain, and
   * free for the purse's ordinary spending after twelve months.
   */
  parishAlms?: number[];
  /**
   * Grain in this market's granary still owned by other markets' merchants, by their market id
   * (`grainTradeFinance` "consign", docs/plan/grain-price-integration.md §10.10): units, paid to that
   * market's treasury as this market's people buy grain.
   */
  consignedGrain?: Record<string, number>;
  /** What the consigning merchants were paid from this month's grain sales (§10.10). */
  consignedGrainPaid?: number;
  /** Alms set aside since the last monthly settlement, added to the month's slot then. */
  parishAlmsPending?: number;
  /** The settlement month whose slot `parishAlms` last opened. */
  parishAlmsMonth?: number;
  /**
   * Share of the market's priced grain need (towns, lodgers, farm buy-back, brewers) its towns could
   * not pay for, averaged over `grainUnpaidDemandMonths` (docs/plan/grain-price-integration.md §10.12).
   */
  unpaidGrainShare?: number;
  /**
   * Share of the towns' own grain need they could not pay for, averaged the same way; grain
   * merchants send nothing to a market at `grainMerchantUnpaidLimit` or above (§10.12).
   */
  urbanUnpaidGrainShare?: number;
  /** The terms the month's staple price was set on, for forecasts after a shipment (§9.2). */
  staplePriceTerms?: {
    /** Share of the need the buyers pay for, that the supply was weighed against (§10.12). */
    paidDemand?: number;
    stockCoverage: number;
    yearSupplyNeed: number;
    seasonal: number;
    base: number;
    /** Harvest coverage taken when none is recorded: 1 once a year of sales is known, else none. */
    harvestDefault: number | null;
  };
  /** Grain farmers offered this market in each calendar month (index 0 = January) over the last year. */
  offeredIntakeByMonth?: number[];
  /**
   * Grain that left this market's granary in each calendar month over the last year, other than to
   * its own eaters and brewers: sent to other markets, or spoiled inside the granary. The market
   * buys it back from its farmers (docs/plan/urban-craft-staffing.md §10.12).
   */
  outflowByMonth?: number[];
  /** Grain sent to other markets since the last farmgate purchase; moved into `outflowByMonth` there. */
  exportedSincePurchase?: number;
  /** Staple food over the storage cap, heaped outside the granary: milled or cheaply exported, else spoils. */
  storageOverflow: number;
  /** Rural surplus the market did not buy this period because it could neither hold nor sell it. */
  unsoldHarvest?: number;
  /**
   * The parish's tithe grain the market did not buy, kept in its barn and offered again with the next
   * harvest, by crop good id (0 without a crop catalogue; lords-share.md §2.2).
   */
  parishGrainStore?: Record<number, number>;
  /** Land tax grain (the main staple) in the lords' storehouses, sold as the market has room (foodProduction.ts). */
  landTaxStore?: number;
  /** The parish's new tithe grain of each calendar month, last seen; a year of it caps the barn. */
  parishTitheByMonth?: number[];
  /** Physical, non-mixed crop lots. Aggregate fields above are a compatibility summary only. */
  stapleCropInventories?: Record<number, StapleCropInventory>;
  /** Consecutive quarters the rural population's food need went unmet by >=5%. Reset below 5%. */
  ruralFoodStressQuarters: number;
  /** Consecutive quarters the urban population's food need went unmet by >=5%. Reset below 5%. */
  urbanFoodStressQuarters: number;
  /** Consecutive quarters the rural population's food need went unmet by >=10%. Reset below 10%. */
  ruralSevereDeficitQuarters: number;
  /** Consecutive quarters the urban population's food need went unmet by >=10%. Reset below 10%. */
  urbanSevereDeficitQuarters: number;
  /**
   * The same streak for each of the market's towns, by Burg id, from that town's own need and what
   * it got (docs/plan/grain-price-integration.md §10.11); towns with no streak are left out.
   * `burg.foodSecurity` is set from it, so a town with money is not starved by its neighbours' want.
   */
  urbanSevereDeficitQuartersByBurg?: Record<string, number>;
  /**
   * The staple each town needed and got in the quarter so far, by Burg id: `burg.foodSecurity` is set from the whole
   * quarter, not its last month (docs/plan/living-shortfall-penalties.md §3.4). Emptied at quarter-end.
   */
  townFoodThisQuarter?: Record<string, { needed: number; satisfied: number }>;
  /**
   * The rural population's own pooled cash under this Market's catchment (docs/plan/
   * economy-coupling-audit.md L2 Phase 2). Credited by farmgate payments in foodProduction.ts
   * (both the immediate cash portion and, later, the deferred grain credit (`claims.ruralGrain`, payables.ts) once urban
   * retail repays it) and debited by householdWealth.ts's state-level poll tax draw. Undefined
   * means "not yet seeded" — see householdWealth.ts's lazy seed from rural `cells.pop` under this
   * Market, not literally 0.
   */
  ruralHouseholdWealth?: number;
  /**
   * Farm families' monthly town need per rural person, in subsistence wages, fixed at the market's
   * first month from the `purseShare` amount (docs/plan/rural-town-spending.md §4.5).
   */
  ruralTownNeedPerHead?: number;
  /** This month's town budget, set when the household goods are settled and cleared by the town spending. */
  ruralTownBudget?: number;
  /** What of `ruralTownBudget` the household goods took. */
  ruralTownGoodsPaid?: number;
  /** What of `ruralTownBudget` is kept for the farms' iron goods (farmIronwareBudget.ts). */
  ruralTownIronwareHeld?: number;
  /** What came into the farm purse since the month was last closed (closeRuralIncomeMonth). */
  ruralIncomeThisMonth?: number;
  /** What came into the farm purse in each of the last twelve months, oldest first: the base of their credit. */
  ruralIncomeMonths?: number[];
  /**
   * Fodder lots sold to the catchment's herds over roughly the last year (×11/12 each month plus the
   * month's sales). Caps how much spare grass the market buys (docs/plan/fodder-purchase-demand-cap.md).
   */
  fodderAnnualUseLots?: number;
  /** Feed period of the market's last hay purchase from its farms: its stock must last a year from it. */
  fodderCutPeriod?: number;
  /**
   * Grain the catchment's farm families bought from this market over roughly the last year (monthly
   * exponential average × 12), once their own larders ran out. Stocked like urban demand
   * (foodProduction.ts). Undefined on older saves = 0.
   */
  ruralMarketDraw?: number;
}

export interface Deal {
  i: number;
  seller: number;
  sellerType: "burg" | "market";
  buyer: number;
  buyerType: "burg" | "market";
  good: number;
  units: number;
  price: number;
  tax: number;
  /**
   * Import duty owed to the importer's state, distinct from `tax` (the exporter's sales tax).
   * Zero/undefined for a domestic deal (both markets in the same state) — see
   * `getImportDuty()` (markets/tradeTerms.ts). docs/plan/economy-coupling-audit.md L10.
   */
  importTax?: number;
  distance?: number;
  durationDays?: number;
  maintenanceCost?: number;
  accountingPeriodDays?: 7 | 30;
  /** Quantity that has not yet been placed on a shipment. Missing on legacy deals means `units`. */
  remainingUnits?: number;
  spawned?: boolean;
  /** Links a market↔market deal to its export-warehouse lot (Phase C). */
  stagingLotId?: number;
  /** Purpose metadata is only set for state-funded material procurement. */
  purpose?: "strategicProcurement" | "metallurgProcurement" | "debugProcurement";
  payerStateId?: number;
  strategicProcurementOrderId?: number;
}

/**
 * Merchant export warehouse lot: goods already removed from retail stock and waiting to load
 * onto a caravan bound for `destinationMarketId`. Survives production-cycle deal wipes.
 * @see docs/plan/merchant-logistics-warehouses.md Phase C
 */
export type ExportStagingLot = {
  livestockCargoIds?: string[];
  id: number;
  /** Origin market (warehouse location). */
  marketId: number;
  destinationMarketId: number;
  goodId: number;
  units: number;
  /** Landed unit cost snapshot at booking (price used on the accounting deal). */
  unitCost: number;
  /** Working capital locked against this lot (Phase D). */
  lockedCapital?: number;
  /** Optional link back to the Deal created when this lot was booked. */
  dealId?: number;
  /** Route metadata copied from the booking deal for packing / UI. */
  distance?: number;
  durationDays?: number;
  maintenanceCost?: number;
  taxPerUnit?: number;
  /** Exporter price paid to the origin market per unit (part of `unitCost`). */
  goodsUnitCost?: number;
  /**
   * Sea carriage per unit inside the freight, held in the exporting market's cash from booking and
   * paid to the hulls' owners when the cargo sails (docs/plan/carrier-freight-payment.md §7 4).
   * Cleared once paid; absent on cargo whose carriage was not paid at booking.
   */
  seaFreightUnitCost?: number;
  /** Price per unit agreed at booking; what the importer pays on arrival for cargo it ordered (`orderedByImporter`). */
  saleUnitPrice?: number;
  /**
   * The importer asked for this cargo (it fell short of its own need): it pays `saleUnitPrice`, agreed at booking,
   * and bears a fall in its price on the way. Absent when the house pushed the cargo there on a price gap, unasked:
   * then the house sells at the importer's price on the day it arrives and bears the fall
   * (docs/plan/labor-per-good.md §10.26).
   */
  orderedByImporter?: boolean;
  paymentTerms?: TradePaymentTerms;
  /** Escrow terms: the importer's cash put up for this lot's units. */
  escrowAmount?: number;
  /** Days this lot has waited without any of it being loaded (§5.3). */
  waitedDays?: number;
  /**
   * Port burg the route's sea leg sails from; the lot does not wait while it is closed
   * (port-freight-queue-and-warehouses.md §10.27). Omitted for land routes and legacy lots.
   */
  seaPortBurgId?: number;
  /**
   * The last loading pass found no cart, barge or hull free for it; the daily pass tries it again
   * once the dispatching market has one (port-freight-queue-and-warehouses.md §10.24).
   */
  awaitingTransport?: boolean;
  /** Days since this fresh cargo left the origin market. Omitted for durable/legacy cargo. */
  freshnessAgeDays?: number;
};

export type TransportAllocation = {
  mode: "land" | "water" | "river";
  transportId: string;
  transportName: string;
  unitCount: number;
  capacitySlots: number;
  usedSlots: number;
  draftAnimalId?: string;
  requiredDraftAnimals?: number;
  /** Concrete Shipbuilding hulls used for a physical water allocation. */
  shipHullIds?: number[];
  /**
   * Land only: vehicles hired from local carriers for this trip, part of `unitCount`. They are
   * not on the market's ledger and go home when the trip ends (port-freight-queue-and-warehouses.md §3).
   */
  hiredUnits?: number;
};

export type TransportAssetState = "available" | "reserved" | "inTransit" | "maintenance";

/** Aggregate land vehicles owned by one market's merchant company. */
export type MerchantLandAssetBalance = {
  assetId: "pack-train" | "cart" | "wagon";
  available: number;
  reserved: number;
  inTransit: number;
  maintenance: number;
  /** Days remaining until the currently-maintained group returns to service. */
  recoveryDays: number;
  /** Hired vehicles of this kind out with the market's cargo now. Not owned (§3 of port-freight-queue-and-warehouses.md). */
  hired?: number;
  /** Hired vehicle-days since the last replenishment; the market orders its own to replace them. */
  hiredDays?: number;
  /** Hired vehicles kept on the road on average in each recent cycle, oldest first, while hiring lasts. */
  recentHiredAverages?: number[];
  /**
   * Horses (market heads) the market paid for with vehicles of this kind it built or bought, spread
   * over all of them. Vehicles it was given at the start carry none (§10.17).
   */
  draftAnimalHeads?: number;
  /** Fewest of this kind standing free at home on any day since the last replenishment. */
  idleLowWater?: number;
  /** Replenishments in a row this kind stood partly idle without hiring, and the fewest idle beyond need. */
  idleCycles?: number;
  idleSurplus?: number;
};

/** Aggregate shallow-draft vessels. Unlike sea hulls, river barges are Economy-owned assets. */
export type MerchantRiverAssetBalance = {
  assetId: "river-barge";
  available: number;
  reserved: number;
  inTransit: number;
  maintenance: number;
  recoveryDays: number;
  /** Rope (Ropes coils) bound in these barges, taken back when a one-way barge is broken up. */
  ropeCoils?: number;
};

/** Economy's durable reference to one Shipbuilding-owned merchant hull. */
export type MerchantWaterAssetReference = {
  shipHullId: number;
  shipClassId: string;
  homeBurgId: number;
  state: TransportAssetState;
  reservationId?: number;
  /**
   * Port the hull lies at, from Shipbuilding's snapshot. Another market's cargo there may charter
   * it (port-freight-queue-and-warehouses.md §4.2). Absent while at sea or on an older save.
   */
  berthBurgId?: number;
  /** Days the hull has lain free at its berth without cargo; ballast sailing waits for it (§4.5). */
  idleDays?: number;
  /** Sailing empty to a port where cargo waits; the hull berths there when `daysLeft` runs out. */
  ballast?: { toBurgId: number; daysLeft: number };
};

/** Durable transport assets owned by a market, separate from saleable Market.goods. */
export type MerchantTransportLedger = {
  marketId: number;
  /** Derived display reference only; marketId remains the ownership key. */
  organizationId?: number;
  landAssets: MerchantLandAssetBalance[];
  /**
   * Carts, wagons and pack trains the market's towns and countryside lend for hire, whether a
   * merchant owns any or not (port-freight-queue-and-warehouses.md §10.14). Refreshed each cycle.
   */
  localCarriers?: { packTrain: number; cart: number; wagon: number };
  /**
   * Share of the hire limits free from the harvest this cycle: at harvest the peasants' teams
   * went to the fields (port-freight-queue-and-warehouses.md §10.27). Absent: all of them.
   */
  localCarrierSeasonFactor?: number;
  riverAssets: MerchantRiverAssetBalance[];
  /** References only; Shipbuilding's ShipHull remains the source of truth. */
  waterAssets: MerchantWaterAssetReference[];
  lastReconciledTick: number;
  /**
   * Cargo slots that could not leave by river since the last replenishment for want of a barge
   * (docs/plan/river-vessels-and-downstream-trade.md §10). Read and reset when barges are ordered.
   */
  riverShortfallSlots?: number;
  /**
   * River cargo slots of strategic procurement that could not leave for want of a barge since the
   * last replenishment, by request (destination market, good, purpose). A request is retried many
   * times a cycle, so each keeps its largest shortfall instead of a sum. Reset with
   * `riverShortfallSlots`.
   */
  strategicRiverShortfallSlots?: Record<string, number>;
  /** Barges sent downstream since the last replenishment. */
  riverDeparturesThisCycle?: number;
  /** Smoothed barges sent downstream per production cycle; sizes the pre-built stock. */
  riverDeparturesPerCycle?: number;
  /**
   * Sea cargo slots trade matching could not book for want of hulls since the last replenishment
   * (long-distance-merchant-reach-capital.md §17). Read and reset when hulls are asked of Shipbuilding.
   */
  seaShortfallSlots?: number;
  /**
   * The same shortfall by the port burg the sea leg leaves from, for cargo shipped through another
   * market's port (port-freight-queue-and-warehouses.md §10.7). Reset with `seaShortfallSlots`.
   */
  seaShortfallByPort?: Record<number, number>;
  /**
   * Cargo between the market's towns and the market that waited in port for a hull since the last
   * replenishment, by port burg, while the shipyard viability check is on (shipbuilding-viability.md
   * §9.7 3). It asks for a hull as trade's shortfall does; kept apart, as it is no unbooked trade.
   */
  townSeaWaitByPort?: Record<number, number>;
};

/**
 * Warehouses of one port burg, counted in cargo slots (docs/plan/port-freight-queue-and-warehouses.md §5).
 * Buildings stay when trade falls; the need grows them a building step at a time.
 */
export type PortWarehouseState = {
  burgId: number;
  /** Cargo slots the port's warehouses hold. */
  capacitySlots: number;
  /** Smoothed slots the port needs: a month's sea cargo through it plus the year's peak queue. */
  needSlots: number;
  /** Sea cargo through the port, decayed by a twelfth each month (about a year's worth). */
  annualSlots: number;
  /** Sea cargo through the port this production cycle. */
  cycleSlots: number;
  /** Sea cargo that sailed from the port, decayed like `annualSlots`; ships expect it (§10.10). */
  annualOutboundSlots?: number;
  /** Sea cargo that sailed from the port this production cycle. */
  cycleOutboundSlots?: number;
  /** Highest sea cargo waiting for a ship in the last year, decayed a twelfth each month. */
  queuePeakSlots: number;
  /** Sea cargo waiting at the last update. */
  queuedSlots: number;
  /** Consecutive months the need has exceeded the capacity. */
  overNeedMonths: number;
  /** Slots of the building under way, and the days it still takes. */
  buildingSlots?: number;
  buildingDaysLeft?: number;
  /** The building under way is the port market's house's (paid for with cargo paid for). */
  buildingByHouse?: boolean;
  /** Slots the port market's house built; their share of the rent is its (§5.2). */
  houseSlots?: number;
  /** Consecutive months with no sea cargo through the port. */
  idleMonths: number;
  lastBuiltYear: number | null;
};

export type TransportReservation = {
  id: number;
  dispatcherMarketId: number;
  caravanId: number;
  allocations: TransportAllocation[];
  state: "reserved" | "inTransit" | "released" | "lost" | "cancelled";
};

/** A durable-asset order. Its output is credited to MerchantTransportLedger, never Market.goods. */
export type TransportAssetOrderStatus = "queued" | "waitingMaterials" | "building" | "completed" | "cancelled";
export type TransportAssetOrder = {
  id: number;
  marketId: number;
  requestedBy: "simulation" | "player";
  blueprintId: "pack-train" | "cart" | "wagon" | "river-barge";
  quantity: number;
  completedQuantity: number;
  /** Player orders may not reserve materials whose total current price exceeds this amount. */
  budgetLimit?: number;
  fundedAmount: number;
  /** Materials removed from market stock but not yet consumed by a completed asset. */
  reservedMaterials: Record<number, number>;
  /** Wages set aside at funding and not yet paid to the wrights (§10.17 of port-freight-queue-and-warehouses.md). */
  reservedWages?: number;
  /** The wage per work point fixed at funding. */
  wagePerWorkPoint?: number;
  workPoints: number;
  status: TransportAssetOrderStatus;
  blockedReason?: "insufficientTreasury" | "budgetLimit" | "missingMaterials" | "missingCraftWorkers";
};

/**
 * Route polyline vertex. Cell id (pack.cells index) is required for grade-aware land travel;
 * `[x, y]` alone falls back to planar-only duration (legacy / speculative rows).
 */
export type TradeRoutePoint = [number, number] | [number, number, number];

export type TradeRouteSegment = {
  /** `water` is retained only for caravans saved before sea and river legs were separated. */
  type: "land" | "water" | "sea" | "river";
  points: TradeRoutePoint[];
  /**
   * Land segments only: 0..1 share of this leg's hops that run on paved `roads`/`railways`
   * track rather than `trails` or open country, snapshotted when the path was planned. Feeds
   * tradeRouteDuration.ts's getSurfaceSpeedMultiplier(). Absent on segments planned before
   * docs/plan/economy-coupling-audit.md L8 stage 2, and on wilderness paths that follow no
   * route at all — both travel at the unpaved speed.
   */
  pavedShare?: number;
};

/** Port / yard accumulation before a commercial shipment sails. */
export type CaravanLoadingState = {
  /** Days already spent waiting for a fuller hold (advanced in Caravans.tick). */
  waitedDays: number;
  /** Sail once waitedDays reaches this, if utilization clears the min floor. */
  maxWaitDays: number;
  /** Preferred fill ratio before early departure (e.g. 0.55). */
  targetUtilization: number;
  /** Hard floor; below this after maxWait the shipment is cancelled rather than sailing nearly empty. */
  minSailUtilization: number;
  /** Capacity the shipment is accumulating toward (usually one vehicle / hull bottleneck). */
  plannedCapacitySlots: number;
  /** Calendar sail days of month (e.g. 1, 10, 20) used for scheduled departures. */
  sailScheduleDays?: number[];
  /** Next calendar sail day (1–31) from the current simulation day. */
  nextSailDay?: number;
  /** Warehouse rent run up waiting in port for a ship, paid when the cargo sails or is sold. */
  portStorageDue?: number;
  /**
   * Staple food lost to pests and damp waiting in port, by good id; taken off the cargo when it
   * sails or is sold (port-freight-queue-and-warehouses.md §4.4).
   */
  portSpoiledUnits?: Record<number, number>;
  /**
   * Month (year * 12 + month - 1) this cargo between a town and its market was last counted as
   * waiting in port for a hull, so that it is counted once a month (shipbuilding-viability.md §9.2).
   */
  hullWaitMonthKey?: number;
};

export interface Caravan {
  i: number;
  seller: number;
  sellerType: "burg" | "market";
  buyer: number;
  buyerType: "burg" | "market";
  payload: {
    livestockCargoIds?: string[];
    goodId: number;
    dealId: number;
    units: number;
    value: number;
    /** Cargo profile snapshotted at loading time so later catalogue edits do not rewrite a manifest. */
    cargoSlotsPerUnit?: number;
    strategicProcurementOrderId?: number;
    /** Present when this payload was taken from an export warehouse lot. */
    stagingLotId?: number;
    /** Working capital still locked against this cargo until arrival / cancel / loss. */
    lockedCapital?: number;
    /** Exporter price per unit paid to the origin market (refunded if the load is cancelled). */
    goodsUnitCost?: number;
    /**
     * Sea carriage per unit inside the freight, held in the exporting market's cash from booking and
     * paid to the hulls' owners when the cargo sails (docs/plan/carrier-freight-payment.md §7 4).
     * Cleared once paid; absent on cargo whose carriage was not paid at booking.
     */
    seaFreightUnitCost?: number;

    /** Price per unit agreed at booking; what the importer pays on arrival for cargo it ordered. */
    saleUnitPrice?: number;
    /** The importer ordered this cargo and bears a fall in price on the way (ExportStagingLot.orderedByImporter). */
    orderedByImporter?: boolean;
    paymentTerms?: TradePaymentTerms;
    /** Escrow terms: the importer's cash put up for this cargo. */
    escrowAmount?: number;
    /**
     * Staple food (Food Ledger) riding free capacity on a commercial caravan.
     * Settled via foodCoLoad helpers, not ordinary retail stock transfer.
     */
    isFoodCoLoad?: boolean;
    /** Farmgate / draw unit cost for food co-load settlement. */
    unitCost?: number;
    /** Days since this fresh cargo left the origin market. Omitted for durable/legacy cargo. */
    freshnessAgeDays?: number;
  }[];
  units: number; // total units
  value: number; // total payload value
  merchantOrganizationId?: number;
  /** Land draft-animal type id (see DRAFT_ANIMAL_TYPES in caravanMovement.ts); "horse" for every caravan today. */
  draftAnimalId: string;
  /** Per-mode convoy / vessel capacity selected when this shipment was loaded. */
  transportAllocations?: TransportAllocation[];
  /** Present only when this caravan has reserved a market-owned land transport asset. */
  transportReservationId?: number;
  /** Market that dispatched the reserved land transport asset. */
  transportDispatcherMarketId?: number;
  routeSegments: TradeRouteSegment[];
  totalDistance: number;
  currentDistance: number;
  /**
   * Spawn-time baked planar legs for advanceCaravan (Phase 2).
   * `endKm` is cumulative planar km; `speedKmPerDay` is fixed until arrival.
   * Missing on legacy caravans → recompute from segments each tick (fallback).
   */
  travelLegs?: { endKm: number; speedKmPerDay: number }[];
  /**
   * `loading` = accumulating cargo at origin (not drawn on the map).
   * `transit` = moving. `arrived` / `lost` are terminal and removed after tick settlement.
   */
  state: "loading" | "transit" | "arrived" | "lost";
  /** Present while state === "loading". */
  loading?: CaravanLoadingState;
  /**
   * Present on a shipment that goes overland or down river to a port before its sea leg
   * (port-freight-queue-and-warehouses.md §4.1, §10.19). The inland carts or barge set the cargo
   * down in the port warehouse and go home; the cargo waits there for a ship, joined by later loads
   * of the same house for the same buyer, and the ship loads it there.
   */
  portTransfer?: {
    /** Index in routeSegments of the first sea segment; the segments before it are the inland stage. */
    seaSegmentIndex: number;
    /** Route km (as travelLegs count them) at which the inland stage ends. */
    atKm: number;
    /** Port burg the cargo is set down at. */
    portBurgId: number;
    /** Set once the inland stage has arrived and the cargo lies in the port warehouse. */
    atPort?: boolean;
  };
  /**
   * Why this shipment left (or was cancelled). Set when leaving loading / cancel-thin.
   * Values: depart-full | depart-local | depart-schedule | depart-overdue | cancelled-thin
   */
  departReason?: "depart-full" | "depart-local" | "depart-schedule" | "depart-overdue" | "cancelled-thin" | "waiting";
}
