import {
  PER_PERSON_NEEDS,
  type PerPersonNeed,
  type PerPersonNeedId,
  WARDROBE_CHILD_FACTOR,
  WARDROBE_POOR_FACTOR
} from "@/data/perPersonNeeds";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { LIVESTOCK_ERA_FLOOR_MODES, type LivestockEraFloorMode } from "@/utils/livestockHusbandryPolicy";
import { pow } from "./deterministicMath";
import { getEconomyRegionProfile } from "./economyRegion";
import { ECONOMY_REGION_DATA, type EconomyRegionData } from "./economyRegionData";
import { worldSettings } from "./worldSettings";

export { LIVESTOCK_ERA_FLOOR_MODES, type LivestockEraFloorMode };

/**
 * Market founding and dissolution (docs/plan/market-founding-viability.md §3.1–3.2). Saved with the
 * world; the economy reads it, the Simulation settings tab edits it.
 */
export const MARKET_SETTINGS_KEY = "fmg-market-settings";

/**
 * Cargo between markets when one is dissolved: `windDown` books no new trade with it and dissolves
 * it once that cargo has arrived; `handOver` dissolves it at once and hands the cargo to the
 * absorbing market. Its own towns' deliveries are handed over in both.
 */
export const MARKET_DISSOLVE_CARGO_MODES = ["windDown", "handOver"] as const;
export type MarketDissolveCargoMode = (typeof MARKET_DISSOLVE_CARGO_MODES)[number];

/**
 * Spare hay at the cut (docs/analytics/hay-surplus-20261031.md): `marketShortfall` has the market buy
 * it up to its farms' shortfall against their winter reserve plans; `farmsFirst` first moves it from
 * farms with spare hay to short farms of the same market, and the market buys for what is still short.
 */
export const HAY_TRADE_MODES = ["marketShortfall", "farmsFirst"] as const;
export type HayTradeMode = (typeof HAY_TRADE_MODES)[number];

/**
 * The merchants' share of a market's surplus payout (docs/analytics/hay-trade-modes-20261101.md §12):
 * `houseCapital` puts it into their market's trading house as each merchant's stake, as far as the
 * house wants capital, and pays what it does not take as the market's local wages; `wealth` adds it
 * to the merchants' own wealth.
 */
export const MERCHANT_PROFIT_USES = ["houseCapital", "wealth"] as const;
export type MerchantProfitUse = (typeof MERCHANT_PROFIT_USES)[number];

/**
 * How a market pays for the hay it buys at the cut (docs/analytics/hay-trade-modes-20261101.md §13):
 * `onCredit` owes it to the farms and repays them as the Fodder sells, as it does for grain; `cash`
 * pays at the cut from its cash, which then sits in the market until the next cut.
 */
export const HAY_PAYMENT_MODES = ["onCredit", "cash"] as const;
export type HayPaymentMode = (typeof HAY_PAYMENT_MODES)[number];

/**
 * How a market takes the goods its towns make (docs/plan/market-goods-settlement.md §2.2):
 * `consignment` buys what its cash allows and holds the rest for the town, paying for it once it has
 * sold; `cash` takes only what its cash buys, and the rest of the town's output is lost.
 */
export const CRAFT_SALE_PAYMENT_MODES = ["consignment", "cash"] as const;
export type CraftSalePaymentMode = (typeof CRAFT_SALE_PAYMENT_MODES)[number];

/**
 * Whether households pay the market for the drinks and foods they take from its stock
 * (docs/plan/market-goods-settlement.md §2.1, docs/plan/labor-per-good.md §10.29): `countryside` (the default), the
 * farm families pay for their part, by their demand on the market, from a month's town spending of the farm purse, and
 * take only what they pay for, while the towns take theirs without payment and their treasuries pay for the consigned
 * goods so taken (`freeGoodsTownPayment`); `pay`, the town purses above their buffer pay as well. With today's
 * household incomes `pay` leaves most of the ale undrunk (docs/analytics/market-goods-settlement-20261106.md §3).
 * The former `free`, where the farm families too took for nothing, left the markets paying the farms for the cheese,
 * wine and honey they gave away, and their debts grew every year (docs/analytics/market-cash-20261219.md §6, §7); a
 * saved `free` reads as the default.
 */
export const HOUSEHOLD_GOODS_PAYMENT_MODES = ["countryside", "pay"] as const;
export type HouseholdGoodsPaymentMode = (typeof HOUSEHOLD_GOODS_PAYMENT_MODES)[number];
/**
 * Who pays the towns for the consigned goods the towns' households took without paying (`householdGoodsPayment`
 * countryside): `townTreasury`,
 * the treasuries of the towns whose households took them, as far as they hold it; `none`, nobody, and the consigning
 * towns are not paid (docs/plan/town-purse-intra-month.md §5 P4).
 */
export const FREE_GOODS_TOWN_PAYMENT_MODES = ["townTreasury", "none"] as const;
export type FreeGoodsTownPaymentMode = (typeof FREE_GOODS_TOWN_PAYMENT_MODES)[number];

/**
 * When a market repays the farms the grain it bought on credit (docs/plan/grain-quarter-day-payment.md):
 * `monthly` repays it first from every month's retail and cash; `quarterDays` repays it only in the
 * months of the English quarter days (Lady Day, Midsummer, Michaelmas, Christmas), so the cash in
 * between buys the towns' goods.
 */
/**
 * How much farm families spend each month in their market's towns: `need` from what they need at the
 * local wage level and how their purse stands to a few months of it; `purseShare` a fixed share of
 * the purse (docs/plan/rural-town-spending.md).
 */
export const RURAL_TOWN_SPENDING_MODES = ["need", "purseShare"] as const;
export type RuralTownSpendingMode = (typeof RURAL_TOWN_SPENDING_MODES)[number];

/**
 * Who buys footwear: `everyone` the towns and the countryside at `footwearPairsPerPerson`;
 * `townsOnly` the towns at a quarter pair a year, as before (docs/plan/leather-uses.md §4.1).
 */
export const FOOTWEAR_DEMAND_MODES = ["everyone", "townsOnly"] as const;
export type FootwearDemandMode = (typeof FOOTWEAR_DEMAND_MODES)[number];

/**
 * Where a state's markets buy the salt its own saltworks cannot make (docs/plan/salt-season-trade.md):
 * `shortfall` from the works of states that have already met their own needs this month;
 * `withoutWorks` only states with no saltworks of their own buy abroad, as before.
 */
export const SALT_IMPORT_MODES = ["shortfall", "withoutWorks"] as const;
export type SaltImportMode = (typeof SALT_IMPORT_MODES)[number];

/**
 * Base values of Boots, Leather Goods and Candles: `historical` against grain and the medieval
 * prices; `legacy` the authored values (docs/plan/household-goods-values.md §5).
 */
export const HOUSEHOLD_GOOD_VALUE_MODES = ["historical", "legacy"] as const;
export type HouseholdGoodValueMode = (typeof HOUSEHOLD_GOOD_VALUE_MODES)[number];

/** Hides and tallow off the map: `staple` the port markets sell their surplus; `off` none, as before. */
export const BYPRODUCT_EXPORT_MODES = ["staple", "off"] as const;
/** Wool off the map: `barter` for return goods, `barterAndCoin` for return goods + silver for excess, `coin` for silver only, `off` none (docs/plan/wool-closed-market.md §6, sheep-target-setting.md §22–§23). */
export const WOOL_EXPORT_MODES = ["barter", "barterAndCoin", "coin", "off"] as const;
export type WoolExportMode = (typeof WOOL_EXPORT_MODES)[number];
/** How buyers split a heat need between Wood and Peat (docs/plan/fuel-price-share.md). */
export const FUEL_CHOICE_MODES = ["priceShare", "cheapest"] as const;
export type FuelChoiceMode = (typeof FUEL_CHOICE_MODES)[number];
/** How far ahead the bogs cut Peat for the market (docs/plan/peat-cut-plan.md). */
export const PEAT_CUT_PLAN_MODES = ["yearlyAverage", "smoothedDraw"] as const;
export type PeatCutPlanMode = (typeof PEAT_CUT_PLAN_MODES)[number];
/** What guilds do with their treasury beyond their working capital (docs/plan/guild-spending.md). */
export const GUILD_SURPLUS_USE_MODES = ["spend", "keep"] as const;
export type GuildSurplusUseMode = (typeof GUILD_SURPLUS_USE_MODES)[number];
/** How often a town's treasury above its comfortable level goes to its market and State (docs/plan/town-purse-intra-month.md). */
export const TOWN_SURPLUS_SWEEP_MODES = ["annual", "monthly"] as const;
export type TownSurplusSweepMode = (typeof TOWN_SURPLUS_SWEEP_MODES)[number];
/** How much cheese a dairy cell makes for its market (docs/plan/dairy-supply-use.md §3.1). */
export const CELL_CHEESE_SALE_MODES = ["demandGap", "allMilk", "fixedShare"] as const;
export type CellCheeseSaleMode = (typeof CELL_CHEESE_SALE_MODES)[number];
/** Whether farm families eat their own milk as cheese every month (docs/plan/dairy-supply-use.md §3.2). */
export const RURAL_DAIRY_USE_MODES = ["eat", "reserveOnly"] as const;
export type RuralDairyUseMode = (typeof RURAL_DAIRY_USE_MODES)[number];
/** Dairy demand from a slow tradition and the cheese price, or the old fixed targets (docs/plan/dairy-demand.md). */
export const DAIRY_DEMAND_MODES = ["tradition", "fixedTargets"] as const;
export type DairyDemandMode = (typeof DAIRY_DEMAND_MODES)[number];
/** The cheese price the elasticity is measured against: the cost of making it here, or the good's value. */
/** What the dairy tradition follows: the milk of the market's own herds, or also the dairy its people bought in. */
export const DAIRY_TRADITION_SOURCE_MODES = ["herdsAndPurchases", "herdsOnly"] as const;
export type DairyTraditionSourceMode = (typeof DAIRY_TRADITION_SOURCE_MODES)[number];
/** Cash held back from bedding: for wardrobes still on the shelf this month, or for the whole unmet wardrobe need. */
export const BEDDING_CASH_RESERVE_MODES = ["buyableWardrobes", "wardrobeNeed"] as const;
export type BeddingCashReserveMode = (typeof BEDDING_CASH_RESERVE_MODES)[number];
/** What sets the treasury level above which a State spends (docs/plan/state-reserve-scale.md). */
export const STATE_RESERVE_FLOOR_MODES = ["incomeOnly", "perHead"] as const;
export type StateReserveFloorMode = (typeof STATE_RESERVE_FLOOR_MODES)[number];
export const CHEESE_REFERENCE_PRICE_MODES = ["productionCost", "goodValue"] as const;
export type CheeseReferencePriceMode = (typeof CHEESE_REFERENCE_PRICE_MODES)[number];
export type ByproductExportMode = (typeof BYPRODUCT_EXPORT_MODES)[number];

/**
 * Who burns candles: `everyone` the towns and the countryside at `candleKgPerPerson`;
 * `townsOnly` the towns at 1 kg a person a year, as before (docs/plan/candle-demand.md §4.1).
 */
export const CANDLE_DEMAND_MODES = ["everyone", "townsOnly"] as const;
export type CandleDemandMode = (typeof CANDLE_DEMAND_MODES)[number];

/**
 * Where rural households make their tallow candles when `candleDemand` is `everyone`:
 * `homeDip` farms retain tallow from their own slaughter and dip candles at home (no town purse or
 * rural town-budget contention); `townWorkshop` buys them through the market's town chandlers
 * (docs/plan/economy/goods-balance-and-byproduct-audit.md §5 Phase 2).
 */
export const RURAL_TALLOW_CANDLES_MODES = ["homeDip", "townWorkshop"] as const;
export type RuralTallowCandlesMode = (typeof RURAL_TALLOW_CANDLES_MODES)[number];

/**
 * Work in a lot of Boots: `perDay` about a pair a shoemaker a day; `legacy` a pair a month, as
 * before (docs/plan/footwear-capacity.md §5.1).
 */

/**
 * How the slaughter by-products and the goods the towns buy to a target are priced:
 * `stockAndDemand` from their stock against the towns' targets; `legacy` as before, when the
 * by-products were never priced and only purchases moved them (docs/plan/byproduct-prices.md §3).
 */
export const BYPRODUCT_PRICING_MODES = ["stockAndDemand", "legacy"] as const;
export type ByproductPricingMode = (typeof BYPRODUCT_PRICING_MODES)[number];
/** What demand a raw good's price is reckoned from (docs/plan/raw-good-processing-demand.md). */
export const RAW_GOOD_DEMAND_MODES = ["withProcessingUse", "modelOnly"] as const;
export const MERCHANT_PRODUCTION_ORDER_MODES = ["on", "off"] as const;
/** Who burns a market's Tar: the farms of its pine forest, or only its town workshops (docs/plan/forest-tar-kilns.md). */
export const FOREST_TAR_KILN_MODES = ["on", "off"] as const;
export type ForestTarKilnMode = (typeof FOREST_TAR_KILN_MODES)[number];
/** Who is paid a mine's royalty (docs/plan/lords-domain.md §4.3). */
export const MINE_ROYALTY_OWNER_MODES = ["mineOwner", "stateForm"] as const;
export type MineRoyaltyOwnerMode = (typeof MINE_ROYALTY_OWNER_MODES)[number];
/** Who is paid the town workshops' market toll (docs/plan/lords-domain.md §4.4). */
export const MARKET_TOLL_OWNER_MODES = ["marketOwner", "state"] as const;
/** Whether the farm families pay a tenth of the grain harvest to the church (docs/plan/lords-share.md §2.2). */
export const HARVEST_TITHE_MODES = ["on", "off"] as const;
export type HarvestTitheMode = (typeof HARVEST_TITHE_MODES)[number];
/** How the farm families pay the harvest tithe: grain from the harvest, or its value in money (lords-share.md §2.2). */
export const HARVEST_TITHE_PAYMENT_MODES = ["kind", "cash"] as const;
export type HarvestTithePaymentMode = (typeof HARVEST_TITHE_PAYMENT_MODES)[number];
export type MarketTollOwnerMode = (typeof MARKET_TOLL_OWNER_MODES)[number];
export type MerchantProductionOrderMode = (typeof MERCHANT_PRODUCTION_ORDER_MODES)[number];
export type RawGoodDemandMode = (typeof RAW_GOOD_DEMAND_MODES)[number];
/**
 * What the annual crew review of a smelter or a mine looks at for its ingots or ores (docs/plan/iron-supply.md
 * §26.13, §26.15): the months of demand its market holds in them, or their price (§26.8).
 */
export const HIRING_BASIS_MODES = ["stockMonths", "price"] as const;
export type HiringBasisMode = (typeof HIRING_BASIS_MODES)[number];
/**
 * What a mine's annual crew review looks at for its ores (docs/plan/iron-supply.md §26.15, §26.19): their price,
 * the months of demand its market holds in them, or their price capped by the crew of the smelter on its deposit.
 */
export const MINE_HIRING_BASIS_MODES = ["price", "stockMonths", "smelterCap"] as const;
export type MineHiringBasisMode = (typeof MINE_HIRING_BASIS_MODES)[number];
export const CHARACTER_RESERVE_MODES = ["byTier", "legacy"] as const;
export type CharacterReserveMode = (typeof CHARACTER_RESERVE_MODES)[number];
export const HEIRLESS_ESTATE_MODES = ["town", "keep"] as const;
export const HAY_CATCH_UP_MODES = ["aftermath", "legacy"] as const;
export type HayCatchUpMode = (typeof HAY_CATCH_UP_MODES)[number];
export const RURAL_WORK_YEAR_MODES = ["offField", "legacy"] as const;
export type RuralWorkYearMode = (typeof RURAL_WORK_YEAR_MODES)[number];
export const GRAIN_FEED_MODES = ["fodderGrains", "off"] as const;
export type GrainFeedMode = (typeof GRAIN_FEED_MODES)[number];
export const FEED_SHORTFALL_RESPONSE_MODES = ["random", "work", "herd", "legacy"] as const;
export type FeedShortfallResponseMode = (typeof FEED_SHORTFALL_RESPONSE_MODES)[number];
export const FEED_SHORTFALL_TIMING_MODES = ["sameSummer", "nextYear"] as const;
export type FeedShortfallTimingMode = (typeof FEED_SHORTFALL_TIMING_MODES)[number];
/** Lean stock carry their unmet feed as lost condition and give lighter carcasses until refed, or the legacy rule (docs/plan/livestock-lean-condition.md). */
export const LEAN_CONDITION_MODES = ["carcass", "off"] as const;
export type LeanConditionMode = (typeof LEAN_CONDITION_MODES)[number];
export const LEAN_CULL_MODES = ["unfed", "off"] as const;
export type LeanCullMode = (typeof LEAN_CULL_MODES)[number];
export const FODDER_VALUE_MODES = ["historical", "legacy"] as const;
export type FodderValueMode = (typeof FODDER_VALUE_MODES)[number];
export const FEED_CRISIS_BUDGET_MODES = ["worth", "nearCull", "off"] as const;
export type FeedCrisisBudgetMode = (typeof FEED_CRISIS_BUDGET_MODES)[number];
export const LEAN_DEATH_MODES = ["die", "off"] as const;
export type LeanDeathMode = (typeof LEAN_DEATH_MODES)[number];
export const RURAL_REST_DAYS_MODES = ["byPeriod", "custom"] as const;
export type RuralRestDaysMode = (typeof RURAL_REST_DAYS_MODES)[number];
export const URBAN_HARVEST_HELP_MODES = ["cornAndHay", "legacy"] as const;
export type UrbanHarvestHelpMode = (typeof URBAN_HARVEST_HELP_MODES)[number];
export const HAY_PLAN_HERD_MODES = ["wintered", "current"] as const;
export type HayPlanHerdMode = (typeof HAY_PLAN_HERD_MODES)[number];
export const HERD_OFFTAKE_SPREAD_MODES = ["toRenewal", "legacy"] as const;
export type HerdOfftakeSpreadMode = (typeof HERD_OFFTAKE_SPREAD_MODES)[number];
/** Where the sheep target per rural person is kept: shared over a state's or province's cells by their spare grazing land, or in each cell (docs/plan/sheep-target-setting.md §15). */
export const SHEEP_TARGET_RANGE_MODES = ["province", "state", "cell"] as const;
export type SheepTargetRangeMode = (typeof SHEEP_TARGET_RANGE_MODES)[number];
export const WOOL_HERD_BALANCE_MODES = ["marketPrice", "fixed"] as const;
export type WoolHerdBalanceMode = (typeof WOOL_HERD_BALANCE_MODES)[number];
/** How livestock body weights, carcass yields, tallow share and pasture yields scale across eras and tech (docs/plan/economy/livestock-era-and-tech-hybrid.md). */
export const LIVESTOCK_ERA_SCALING_MODES = ["hybrid", "fixed"] as const;
export type LivestockEraScalingMode = (typeof LIVESTOCK_ERA_SCALING_MODES)[number];
export const BYPRODUCT_FARMGATE_MODES = ["pay", "free"] as const;
export type ByproductFarmgateMode = (typeof BYPRODUCT_FARMGATE_MODES)[number];
export type HeirlessEstateMode = (typeof HEIRLESS_ESTATE_MODES)[number];
export const STATE_BUDGET_INCOME_MODES = ["allRevenue", "pollTax"] as const;
export type StateBudgetIncomeMode = (typeof STATE_BUDGET_INCOME_MODES)[number];
export const GUILD_MASTER_SEAT_MODES = ["byWorkshop", "legacy"] as const;
export type GuildMasterSeatMode = (typeof GUILD_MASTER_SEAT_MODES)[number];
export const GUILD_MASTER_INCOME_MODES = ["workshop", "stipend"] as const;
export type GuildMasterIncomeMode = (typeof GUILD_MASTER_INCOME_MODES)[number];
export const WAX_SURPLUS_MODES = ["tithe", "keep"] as const;
export type WaxSurplusMode = (typeof WAX_SURPLUS_MODES)[number];

export const GRAIN_REPAYMENT_MODES = ["quarterDays", "monthly"] as const;
export type GrainRepaymentMode = (typeof GRAIN_REPAYMENT_MODES)[number];
/** How much grain a market buys at a quarter (docs/plan/staple-price-harvest-coverage.md §7). */
export const GRAIN_PURCHASE_CAP_MODES = ["harvestBridge", "twelveMonths"] as const;
export type GrainPurchaseCapMode = (typeof GRAIN_PURCHASE_CAP_MODES)[number];
/**
 * Whether town merchants carry grain on the price gap between markets (merchants), or only the
 * granary shortfall imports move it and price gaps are left to players (off)
 * (docs/plan/grain-price-integration.md §7, §9.3).
 */
export const GRAIN_ARBITRAGE_MODES = ["merchants", "off"] as const;
export type GrainArbitrageMode = (typeof GRAIN_ARBITRAGE_MODES)[number];
/** Whether a State in an active or severe harvest failure lets no grain go abroad (§9.3). */
export const GRAIN_DEARTH_EMBARGO_MODES = ["on", "off"] as const;
export type GrainDearthEmbargoMode = (typeof GRAIN_DEARTH_EMBARGO_MODES)[number];
/** Whether great houses carry staple grain to and from markets centred on tiny villages (grain-price-integration.md §10). */
/**
 * Who finances merchant grain shipments: `consign` — the exporting market's merchants keep the grain
 * they carry as their own in the buying market's granary and are paid only as its people buy it
 * (grain-price-integration.md §10.10); `merchants` — the buying market's treasury pays on arrival, the
 * exporting merchants lending what it cannot (§10.4); `buyer` — only the buyer's room for inter-market
 * cargo, as for other goods.
 */
export const GRAIN_TRADE_FINANCE_MODES = ["consign", "merchants", "buyer"] as const;
/**
 * What the staple price weighs the supply against (grain-price-integration.md §10.12): `purse` — the
 * need the buyers can pay for, so grain left unsold for want of money lowers the price; `need` —
 * King's law on the need alone, whether or not it is paid for.
 */
export const GRAIN_PRICE_DEMAND_MODES = ["purse", "need"] as const;
export type GrainPriceDemandMode = (typeof GRAIN_PRICE_DEMAND_MODES)[number];
export type GrainTradeFinanceMode = (typeof GRAIN_TRADE_FINANCE_MODES)[number];
/**
 * How a market repays merchant grain shipments (grain-price-integration.md §10.6): `shared` — its grain
 * sales repay them and the farms' grain debt in proportion to each; `last` — the earlier rule, from
 * the cash left after every farm debt in the monthly payout.
 */
export const GRAIN_DEBT_REPAYMENT_MODES = ["shared", "last"] as const;
export type GrainDebtRepaymentMode = (typeof GRAIN_DEBT_REPAYMENT_MODES)[number];
/** What bounds the grain merchants' credit (grain-price-integration.md §10.8): the buyer's grain `sales`, or its grain `need` at its price (the earlier rule). */
export const GRAIN_MERCHANT_CREDIT_BASES = ["sales", "need"] as const;
export type GrainMerchantCreditBasis = (typeof GRAIN_MERCHANT_CREDIT_BASES)[number];
/** `parish`: the parish clergy keep a share of the tithe as alms for townspeople who cannot buy their grain (grain-price-integration.md §10.9); `off`: none. */
export const GRAIN_CHURCH_ALMS_MODES = ["parish", "off"] as const;
export type GrainChurchAlmsMode = (typeof GRAIN_CHURCH_ALMS_MODES)[number];
/** `councils`: towns sell grain cheap from their treasuries in a dearth (grain-price-integration.md §10.7), a later and Flemish practice; `off`: none (England 1290-1320). */
export const GRAIN_TOWN_RELIEF_MODES = ["councils", "off"] as const;
export type GrainTownReliefMode = (typeof GRAIN_TOWN_RELIEF_MODES)[number];
/** Where lords forbid hand querns to make the townspeople grind at their mills (grain-milling-methods.md §4.2). */
export const HAND_QUERN_SUPPRESSION_MODES = ["off", "lordMills", "all"] as const;
export type HandQuernSuppressionMode = (typeof HAND_QUERN_SUPPRESSION_MODES)[number];
export const GRAIN_VILLAGE_LIMIT_MODES = ["exempt", "held"] as const;
export type GrainVillageLimitMode = (typeof GRAIN_VILLAGE_LIMIT_MODES)[number];

/** Calendar months of the English quarter days: Lady Day (25 Mar), Midsummer, Michaelmas, Christmas. */
export const QUARTER_DAY_MONTHS: readonly number[] = [3, 6, 9, 12];

export type MarketSettings = {
  /** A town promoted during the run opens a market only this many generation spacings from every market centre. */
  foundingSpacingFactor: number;
  /** A market dissolves when its rural purse per head stays below this share of the median market's. */
  dissolveWealthShare: number;
  /** ...for this many consecutive months. */
  dissolveMonths: number;
  dissolveCargo: MarketDissolveCargoMode;
  hayTrade: HayTradeMode;
  hayPayment: HayPaymentMode;
  craftSalePayment: CraftSalePaymentMode;
  householdGoodsPayment: HouseholdGoodsPaymentMode;
  freeGoodsTownPayment: FreeGoodsTownPaymentMode;
  grainRepayment: GrainRepaymentMode;
  grainPurchaseCap: GrainPurchaseCapMode;
  grainArbitrage: GrainArbitrageMode;
  grainDearthEmbargo: GrainDearthEmbargoMode;
  /**
   * `exempt`: staple grain is not held to the great houses' village limit, like wool and metal.
   * `held`: the earlier rule (docs/plan/grain-price-integration.md §10).
   */
  grainVillageLimit: GrainVillageLimitMode;
  grainTradeFinance: GrainTradeFinanceMode;
  grainPriceDemand: GrainPriceDemandMode;
  /** Months over which the share of the grain need left unpaid for want of money is averaged (§10.12). */
  grainUnpaidDemandMonths: number;
  /**
   * Grain merchants send no grain to a market whose averaged unpaid share of the need is at least
   * this: its people cannot pay for the grain it already has (§10.12). 1 never stops them.
   */
  grainMerchantUnpaidLimit: number;
  grainDebtRepayment: GrainDebtRepaymentMode;
  grainTownRelief: GrainTownReliefMode;
  grainChurchAlms: GrainChurchAlmsMode;
  /** With `grainChurchAlms` "parish": the share of the parish's tithe kept as alms, spent within twelve months. */
  churchAlmsShare: number;
  grainMerchantCreditBasis: GrainMerchantCreditBasis;
  /** With `grainTownRelief` "councils": the relief price as a multiple of the market's base grain price. */
  grainReliefPriceMultiple: number;
  /**
   * With `grainTradeFinance` "merchants": months of the buying market's grain need, at its price,
   * the grain merchants will let it owe (grain-price-integration.md §10.4).
   */
  grainMerchantCreditMonths: number;
  /**
   * Yearly loss of staple grain, spread over the days it travels between markets (granary shortfall
   * imports, merchant grain and food co-loads). Claridge and Langdon (2011): stored grain lost up to
   * 10% a year (docs/plan/grain-price-integration.md §10.5).
   */
  grainTransitLossPerYear: number;
  /**
   * Freight of a wain of grain carted one kilometre by road, per cent of its value; other goods pay
   * by their load. Masschaele (1993): ten miles of road raised the price of wheat about 4%
   * (docs/plan/freight-per-km.md §2).
   */
  landFreightPercentPerKm: number;
  /**
   * Freight by sea against the road for the same load and distance. Long sea hauls (Gascon wine,
   * Baltic grain) paid a fifteenth to a fiftieth of the road a kilometre (freight-per-km.md §2).
   */
  seaFreightFactor: number;
  /**
   * Freight by river against the road for the same load and distance. The 1665 salt granaries of the
   * grandes gabelles paid a fifth (the Seine, upstream and with its tolls) to a tenth (the Loire) of
   * the road a kilometre (freight-per-km.md F3); Masschaele's English accounts put it at a half.
   */
  riverFreightFactor: number;
  ruralTownSpending: RuralTownSpendingMode;
  /** Months of their monthly need farm families keep in their purse (one quarter-day term). */
  ruralPurseMonths: number;
  /**
   * Months of their mean monthly income farm families may owe the market for the household goods they take on account
   * (docs/plan/labor-per-good.md §10.32); 0 takes nothing on account.
   */
  ruralGoodsCreditMonths: number;
  /**
   * Months of their mean monthly income a town's households may owe the market for the household goods they take on
   * account (docs/plan/labor-per-good.md §10.33); 0 takes nothing on account, and they take the rest without paying.
   */
  townGoodsCreditMonths: number;
  /** How their spending follows the purse above that reserve: 1 spends the purse over `ruralPurseMonths`. */
  ruralSpendElasticityAbove: number;
  /** ...and below it: under 1, they cut back less than the purse falls and it never pins at zero. */
  ruralSpendElasticityBelow: number;
  /** Multiplier on the per-head need fixed at a market's first month from the `purseShare` amount. */
  ruralTownServices: number;
  /**
   * That need as kilograms of the staple a person a year at the local price, the same for every market. 0 fixes it
   * market by market from the purse it holds when first asked, which differs by what was bought before
   * (docs/plan/clothing-light-sake-japan.md §5.3).
   */
  ruralTownNeedStapleKg: number;
  /** Share of farm families' town budget kept for their payments to the towns; goods from stock take at most the rest. */
  ruralTownPaymentShare: number;
  /** Imputed rent of farm houses, a share of the rural staple value; counted in GDP only (docs/plan/rent-and-services-1300.md §4). */
  ruralImputedRent: number;
  /**
   * Extra field labour with no farm tools, a share of the iron-tooled 30 days a hectare; scaled by the
   * missing share of the farm tool stock (docs/plan/iron-distribution.md §5 J-1.4; model, no source).
   */
  farmToolShortfallLabour: number;
  /**
   * Iron of farm tools a cultivated hectare wears out a year, kg; the farms' yearly Tools target
   * (docs/plan/iron-distribution.md §5 J-1.4; Uppland farms, about 100 g a hectare).
   */
  farmToolKgPerHectare: number;
  /**
   * Share of the iron goods' demand a people asks while its state only knows of iron tools (`ironToolsAndDraftAnimals`
   * known); adopted and diffused ask all, locked none (docs/plan/iron-distribution.md §5 J-1 option D1; model).
   */
  ironToolsKnownDemandShare: number;
  /** As `ironToolsKnownDemandShare`, while the state has tried iron tools (`ironToolsAndDraftAnimals` demonstrated). */
  ironToolsDemonstratedDemandShare: number;
  /** Kilograms of tools a town person wears out a year; a set is 500 kg (docs/plan/tools-iron-1300.md). */
  townToolsKgPerPerson: number;
  /**
   * Extra craft labour a lot takes with no town tools, a share of the labour with a full town tool stock; scaled by the
   * missing share of the stock (docs/plan/iron-distribution.md §5 J-1.10 option F-town; model, no source).
   */
  townToolShortfallLabour: number;
  /**
   * Share by which an empty town tool stock slows the guilds' technique gain; scaled by the missing share of the stock
   * (docs/plan/iron-distribution.md §5 J-1.10 option F-town; model, no source).
   */
  townToolShortfallTechnique: number;
  /**
   * Months of the town's and farms' Tools a market holds at world birth, as the start grain (docs/plan/iron-distribution.md
   * §5 J-1.11; model).
   */
  startToolsStockMonths: number;
  /**
   * Share of a state's start treasury the start Tools of its markets may be worth; a state that cannot pay the whole
   * gets the share it can (docs/plan/iron-distribution.md §5 J-1.11; model, no source).
   */
  startToolsTreasuryShare: number;
  /** Lead a town person's roofs, gutters, pipes and window leads take a year, kg (docs/plan/dyes-lead-pewter-1300.md §3.1; model). */
  townLeadKgPerPerson: number;
  /**
   * Lead the village churches' roofs, gutters and window leads take a country person a year, kg, bought by the parish
   * out of its tithe (docs/plan/mineral-earth-composition.md §13; model).
   */
  parishLeadKgPerPerson: number;
  /**
   * Stone and brick a resident of a stable town with the Generic housing recipe takes a year, kg: its masons
   * lay this; a housing backlog or a masonry culture takes more (docs/plan/bulk-building-materials-1300.md §4.4; model).
   */
  townMasonryKgPerPerson: number;
  /** Pewter dishes and cups a town person replaces a year, kg (same plan §3.2; model). */
  townPewterKgPerPerson: number;
  /**
   * New bronze of the bells and castings a person, town or country, takes a year, kg: the Bronze floor
   * (docs/plan/mineral-earth-composition.md §10; model).
   */
  bronzeCastingsKgPerPerson: number;
  /** Iron of a State soldier's arms in the armoury, kg (docs/plan/arms-stockpile.md §4.1; assumed). */
  armsKgPerSoldier: number;
  /** Iron of the militia arms the households keep, kg a person (docs/plan/arms-stockpile.md §4.2; Devon c. 1584). */
  militiaArmsKgPerPerson: number;
  /** Years arms last before they are replaced (docs/plan/arms-stockpile.md §4.1; assumed). */
  armsLifetimeYears: number;
  /** Years an armoury takes to make up what it lacks (docs/plan/arms-stockpile.md §4.1). */
  armsBuildUpYears: number;
  /** Years a horse harness lasts (docs/plan/arms-stockpile.md §4.3; assumed). */
  harnessLifetimeYears: number;
  saltImports: SaltImportMode;
  /** Months of their need the markets keep in salt: the summer's pans must carry them from October to June. */
  saltReserveMonths: number;
  /** Months of their salt need the saltworks sell a market on credit, so summer orders can lay in the reserve. */
  saltCreditMonths: number;
  /**
   * Share of a saltworks' wholesale price its owner keeps as the rent of the pans: the works sell at no less
   * than their cost over one less this share (docs/plan/labor-per-good.md §10.38).
   */
  saltworksRentShare: number;
  /** Sodium share (%) of the grass's dry matter far from the sea (docs/plan/livestock-salt-shortage.md §5.2). */
  inlandHerbageSodium: number;
  /** Sodium share (%) of the grass's dry matter on the sea shore, from the sea spray. */
  coastalHerbageSodium: number;
  /** Kilometres inland over which the sea spray's salt in the grass falls by e. */
  seaSprayDecayKm: number;
  /** Least sodium share (%) of the grass on dry land (under 300 mm of rain), from salt-loving plants and soils. */
  aridHerbageSodium: number;
  /** Share of the herds' body need for salt they take at a salt lick within reach. */
  saltLickShare: number;
  /** Months of their body need for salt the herds' bodies hold before the want shows (§5.4 の1). */
  livestockSaltReserveMonths: number;
  /** Share of the milk lost when the herds' salt reserve is spent. */
  saltMilkLoss: number;
  /** Share of the meat and tallow lost when the herds' salt reserve is spent. */
  saltMaxCarcassLoss: number;
  /** Share of the year's births lost when the herds' salt reserve was spent all year (§5.4 の5). */
  saltBirthLoss: number;
  /** Share of the salt reserve spent beyond which keepers sell the heads they could not salt (§5.4 の6). */
  saltCullThreshold: number;
  /** Times the body reserve the herds' salt deficit may reach before animals die of the want (§5.4 の7). */
  saltDeathMonths: number;
  footwearDemand: FootwearDemandMode;
  /** Pairs of shoes a person wears out a year. */
  footwearPairsPerPerson: number;
  /** Leather in the leather goods other than shoes, as a share of the shoes' leather; 0 makes none. */
  leatherGoodsShare: number;
  /** Share of a market's hides that spoil each month of June to August, when tanners work the fields. */
  summerHideLoss: number;
  /** The market pays the farm families for the hides, tallow and rennet of their slaughtered stock, or takes them free (docs/plan/byproduct-farmgate.md). */
  byproductFarmgate: ByproductFarmgateMode;
  /** A managed herd sells its excess evenly over the months left before the January renewal, or a twelfth of what is left each month (docs/plan/herd-offtake-spread.md). */
  herdOfftakeSpread: HerdOfftakeSpreadMode;
  /** The herd a cell cuts hay for: the one it will winter (each species' larger of present and supported heads), or the present one (docs/plan/hay-plan-herd.md). */
  hayPlanHerd: HayPlanHerdMode;
  /** Town adults help with the corn and hay harvest up to a share, and their workshops lose those days, or the period's small share helps with corn only (docs/plan/urban-harvest-help.md). */
  urbanHarvestHelp: UrbanHarvestHelpMode;
  /** Hay left uncut for want of hands in its month is cut from the regrowth in later months (docs/plan/hay-catch-up.md). */
  hayCatchUp: HayCatchUpMode;
  hayCatchUpMonths: number;
  /** Rural adults also work the days of the year outside the 140 field days, less housework, for herds, hay and household cloth (docs/plan/rural-work-year.md). */
  ruralWorkYear: RuralWorkYearMode;
  ruralWorkDaysPerYear: number;
  ruralChoreDaysPerAdult: number;
  /** Sundays and holy days kept from servile work (hay, cloth): by the historical period, or a custom count. */
  ruralRestDays: RuralRestDaysMode;
  /** Feed short after pasture, hay and bought hay is made up with oats, barley and pulses from the market granary's spare grain (docs/plan/livestock-feed-shortfall.md). */
  grainFeed: GrainFeedMode;
  /** A cell short of feed for a year makes hay on rest days next year ("work") or winters fewer animals ("herd"), drawn at random or fixed (docs/plan/livestock-feed-shortfall.md §7). */
  feedShortfallResponse: FeedShortfallResponseMode;
  feedShortfallWorkShare: number;
  /** A cell answering with work mows on rest days from the summer after the short spring, or only from next year's allocation. */
  feedShortfallTiming: FeedShortfallTimingMode;
  leanCondition: LeanConditionMode;
  /** Months of feed need a herd's body reserve holds before it is wholly spent. */
  leanReserveMonths: number;
  /** Carcass weight lost when the reserve is wholly spent. */
  leanMaxCarcassLoss: number;
  /** Most extra grass, as a share of a month's need, lean stock eat in a month to recover. */
  leanRefeedShare: number;
  /** Lean keepers sell the mouths they could not feed, or keep them (docs/plan/livestock-lean-condition.md §7). */
  leanCull: LeanCullMode;
  /** Share of the body reserve spent before keepers sell unfed mouths. */
  leanCullThreshold: number;
  /** Stock short beyond the body reserve die, or the deficit stops at the reserve. */
  leanDeaths: LeanDeathMode;
  /** Stock about to be sold unfed are fed beyond the month's feed purse, or not (docs/plan/livestock-feed-shortfall.md §10). */
  feedCrisisBudget: FeedCrisisBudgetMode;
  /** Most of the farms' cash spent in a month on feed for stock about to be sold unfed. */
  feedCrisisCashShare: number;
  /** Milk lost when the body reserve is wholly spent (docs/plan/livestock-lean-condition.md §8). */
  leanMilkLoss: number;
  /** Fodder's base value per bale: oats at 4.4 times hay by weight, or the legacy 1 (docs/plan/fodder-value.md). */
  fodderValue: FodderValueMode;
  ruralRestDaysCustom: number;
  /** Most of a town's adults that go out in a harvest or hay month under cornAndHay. */
  urbanHarvestHelpShare: number;
  /**
   * Person-days a kilogram of the smiths' iron goods takes (Tools, Horseshoes, Nails, Cauldrons, Pewter): the smith's
   * work at a penny a pound, Henry VIII's works 1532-43 (docs/plan/labor-per-good.md §3.1, §8). Pewter is cast; until
   * a source is found it takes the smiths' rate.
   */
  smithIronLaborDaysPerKg: number;
  /**
   * Share over what bringing a good costs at which a market without works for it is priced at least
   * (docs/plan/arms-stockpile.md §9.13 H15, H23): at 0 the floor is the trade's break-even and no lot is sent there.
   * 0.1: once the Tools price asked their floor (H40), it gave the iron-poor map 13% more horseshoes and the others
   * no fewer smiths' goods (H43, H44; price-followups-20261221.md §13). Before H40 it only moved the ingots (§7).
   */
  landedCostFloorMargin: number;
  /** Tailor-days a wool wardrobe takes: London 1350, a coat 14-18d at 6d a day (labor-per-good.md §3.1, §8). */
  tailorLaborDaysPerWardrobe: number;
  /** Shoemaker-days a pair of shoes takes: Bristol 1364 piece rates (labor-per-good.md §4, §8). */
  bootsLaborDaysPerPair: number;
  /**
   * Person-days to prepare (wash, comb or card) and spin a kilogram of fibre, added to the cloth's weaving and
   * finishing: Datini's process shares on Munro's weaving (labor-per-good.md §6.2). Flax and hemp take the wool's rate.
   */
  spinningLaborDaysPerKg: number;
  /**
   * Person-days to sell 100 kg of the town's bread of the mills' flour, apart from the baking (labor-per-good.md §8
   * item 4). A provisional value: a seller selling about 80 kg a day; no source gives the day's sales.
   */
  breadSellingLaborDaysPer100Kg: number;
  /**
   * Person-days to sell 1,000 L of the town's ale by the jug, apart from the brewing (labor-per-good.md §8 item 4).
   * A provisional value: a tapster selling about 100 L a day.
   */
  aleSellingLaborDaysPer1000L: number;
  /** Person-days to sell and cart a barrel, apart from the coopering (labor-per-good.md §8 item 4). Provisional. */
  barrelSellingLaborDaysPerBarrel: number;
  /**
   * Person-days of the old-clothes dealers' and menders' work on each wool wardrobe the town's people wear out
   * (labor-per-good.md §8 item 2). Provisional: the tailoring's 2.3 days times Paris 1292's old-clothes dealers to
   * tailors and seamstresses (121 to 227).
   */
  clothesMendingLaborDaysPerWardrobe: number;
  /**
   * Person-days of the cobblers' mending on each pair the town's people wear out (labor-per-good.md §8 item 2).
   * Provisional: the shoemaking's 0.25 days times Paris 1292's cobblers to shoemakers (140 to 226).
   */
  shoeMendingLaborDaysPerPair: number;
  /**
   * Share of the linen of the town's ordinary (not poor) households washed by paid laundresses (labor-per-good.md §6.3,
   * §10 L5). Provisional: fitted to Paris 1292's laundresses against its shoemakers.
   */
  laundryOutsourcedShare: number;
  /**
   * Person-days to wash a piece of linen (§6.3). Three pieces a penny (Percy household, 1512) at a provisional woman's
   * wage of 1½d a day: 0.22.
   */
  laundryLaborDaysPerPiece: number;
  /**
   * Person-days of a barber's bleeding or shave (§6.3), the waiting at the shop included. Provisional: fitted to Paris
   * 1292's barbers against its shoemakers.
   */
  barberLaborDaysPerVisit: number;
  /** Litres a day of each townsperson's water the water carriers bring (§6.3; PER_PERSON_NEEDS.carriedWater). */
  waterCarriedLitersPerPersonDay: number;
  /**
   * Person-days to carry 1,000 L of water (§6.3). Provisional: thirty trips a day with a tankard of about 12 L
   * (London, 1276).
   */
  waterCarryingLaborDaysPer1000L: number;
  /**
   * Person-days to carry a tonne of the town's grain and fuel inside the town (§6.3): a quarter of wheat (218 kg) for
   * about a penny (London 1300-01) against a labourer's 3-3½d a day (London 1350).
   */
  portageLaborDaysPerTonne: number;
  byproductPricing: ByproductPricingMode;
  rawGoodDemand: RawGoodDemandMode;
  /** Beeswax priced from its stock against the towns' candle targets, or by the legacy rule (docs/plan/wax-pricing.md). */
  beeswaxPricing: ByproductPricingMode;
  /** Wax beyond `waxKeepMonths` of a market's use paid to the church as wax rent, or kept (docs/plan/wax-tithe.md). */
  waxSurplus: WaxSurplusMode;
  /** Months of its own use a market keeps of beeswax before the surplus goes to the church. */
  waxKeepMonths: number;
  /** Share of the wax beyond `waxKeepMonths` paid to the church each month. */
  waxTitheRate: number;
  /** Village shoemakers for each 1,000 farm people, counted in their market's towns; used with `everyone`. */
  ruralShoemakersPerThousand: number;
  /**
   * Weight of a rural person against a town person in the wages a market pays from its surplus:
   * carters, threshers and hay hands in its countryside as well as dealers and porters in its towns.
   */
  householdGoodValues: HouseholdGoodValueMode;
  /** Kilograms of tallow the curriers stuff into a hide of shoe, leather-goods and harness leather; 0 none. */
  curryingTallowKgPerHide: number;
  /** Rendered tallow a slaughtered cow, sheep or goat gives, as a share of its live weight. */
  tallowLiveWeightShare: number;
  /** Kilograms of tallow a year the farms keep from their slaughter to salve a sheep; 0 none. */
  sheepSalveTallowKg: number;
  /** Kilograms of tallow a year the farms keep from their slaughter to grease the carts of a horse; 0 none. */
  cartGreaseTallowKg: number;
  /** Kilograms of tallow a year the farms keep from their slaughter per grown head of cattle (breeding + old) for ox-cart, plow and mill grease; 0 none. */
  oxCartGreaseTallowKg: number;
  /** Cattle hides a year the farms keep from their slaughter per grown head of cattle or horse (breeding + old) for agricultural draft harness and repair; 0 none. */
  farmHarnessLeatherPerHead: number;
  /** Barrels of market tallow optionally consumed per barrel of shipbuilding tar for hull graving and launchway grease; 0 none. */
  shipbuildingTallowPerTar: number;
  /** Barrels of soft soap optionally consumed per lot of woolen cloth or blankets for scouring and fulling; 0 none. */
  fullingSoapBarrelsPerLot: number;
  /** Cattle hides optionally consumed per lot of forged ironware (0.4x for iron/steel smelting) for forge and furnace bellows; 0 none. */
  bellowsLeatherPerLot: number;
  /**
   * Months of the towns' use of hides, tallow and rennet at which their stock prices them at their value. 4 puts
   * Leather at 1.1-1.8 times its value once the town multiplier was gone, inside Rogers's hide prices of 1291-1310
   * (docs/plan/arms-stockpile.md §9.13 H20, docs/analytics/price-followups-20261221.md).
   */
  byproductPriceStockMonths: number;
  /**
   * Months of a town's essentials (its food at the local retail price and an average month's fuel)
   * its households keep before spending on trades and services (docs/plan/town-household-reserve.md).
   */
  urbanHouseholdReserveMonths: number;
  byproductExport: ByproductExportMode;
  /** Months of its own use of hides and tallow a port market keeps before selling the rest off the map. */
  byproductExportReserveMonths: number;
  /** Share of that surplus a port market ships in a month. */
  byproductExportShare: number;
  /** `staple`: the port markets ship their Beeswax beyond their own use with the hides and tallow; `off`: they keep it. */
  beeswaxExport: ByproductExportMode;
  /**
   * `barter` (default): foreign buyers take the port markets' wool beyond their keep and its domestic keep, and
   * pay in return goods (STAPLE_RETURN_GOODS) of the same value, not in coin, so no money comes in from off the
   * map. They take only as much as the return goods' `byproductReturnMonths` target can hold (docs/plan/wool-closed-market.md §6).
   * `off`: no wool leaves the map.
   */
  woolExport: WoolExportMode;
  /** Price the foreign buyers pay for wool at a port market, a share of its value. */
  woolExportPriceShare: number;
  /**
   * Months of the inland markets' wool use the ports hold back from the foreign buyers, so the
   * once-a-year clip can reach inland weavers all year (docs/plan/wool-domestic-trade.md).
   */
  woolExportDomesticMonths: number;
  /**
   * Months of their homes' wool need the farm families keep from the clip before they offer the rest to the
   * market (`keepHomeWool`; docs/plan/labor-per-good.md §10.14). A year's keep left the towns' weavers no wool.
   */
  homeWoolKeepMonths: number;
  /**
   * Tolls a cargo pays on a trade between two markets of one state, as a share of its price, in place
   * of the state's sales tax (docs/plan/wool-domestic-trade.md).
   */
  domesticTradeToll: number;
  /**
   * Months of its average farmgate buying a market's merchants may owe for cargo from other markets on
   * top of its cash: the buyer's purchase room (docs/plan/trade-buyer-credit.md).
   */
  tradeBuyerCreditMonths: number;
  /**
   * Share of the sale a town workshop pays when it sells to its own market, in place of the State
   * sales tax and never above it (docs/plan/workshop-toll-war-subsidy.md §2.1).
   */
  craftSaleToll: number;
  /**
   * `marketOwner`: the market toll goes to the owner of the town's market right, by default the lord
   * of the town's land (docs/plan/lords-domain.md §4.4). `state`: the earlier rule, the state treasury.
   */
  marketTollOwner: MarketTollOwnerMode;
  /**
   * Share of the grain ground that a town's mills take as multure, paid by the market to the owner of
   * the mill right (docs/plan/lords-domain.md §4.4). 1/16 is Langdon's working national average;
   * tolls ran from 1/32 in the south to 1/13 for northern villeins (Holt 1988). 0 is the earlier rule.
   */
  millMultureShare: number;
  /**
   * Flour sacks (50 kg, from 62.3 kg of grain) one mill grinds a month, a mill being one pair of stones
   * (docs/plan/town-flour-share.md §2). Langdon (2004): a pair of stones ground 250-500 quarters a year in
   * ordinary work, 73-146 sacks a month; 110 is the middle. 1 is the earlier rule (one recipe a month).
   */
  millSacksPerMonth: number;
  /**
   * Flour sacks a pair of stones is counted to grind a month when the towns' and villages' mills are planned
   * (docs/plan/grain-milling-methods.md §14, option C). Langdon's lower rate, 250 quarters a year (73 sacks): the
   * mills were built with slack, so the sources count more of them than full work would need. The monthly grinding
   * still runs at `millSacksPerMonth`.
   */
  millPlanSacksPerMonth: number;
  /**
   * The least flux (`cells.fl`) of a brook that turns a village watermill, below the formed rivers'
   * `MIN_FLUX_TO_FORM_RIVER` (30) that FMG draws (docs/plan/grain-milling-methods.md §18). A farm cell on or next to
   * such a brook keeps one pair of stones on it. The village mills are not drawn, so the brooks need not be. 20:
   * about 92% of the countryside's bread lives by water, and the map's watermills outnumber its windmills about
   * 4.5 to 1 (sources: about 5). 30 or more: formed rivers only.
   */
  villageBrookMinFlux: number;
  /**
   * How far a town's or a market's yearly new mill plan may stray from the mills it has before they are rebuilt
   * to it, as a share of its pairs of stones (docs/plan/grain-milling-methods.md §20). Within it the mills stand
   * as built; a change of the planning settings replans every mill at once. 0: follow the plan every year.
   */
  millReplanTolerance: number;
  /**
   * Share of the bread they want that households grind at home on querns even where a mill grinds (§14, option A:
   * to keep the multure and the walk; Langdon: querns ground about a fifth). Where querns are forbidden, this times
   * `handQuernSuppressedShare`. The mills are planned and the flour bought for the rest.
   */
  homeQuernShare: number;
  /**
   * Share of the towns' staple, ale left out, the townspeople would eat as bread (docs/plan/grain-milling-methods.md
   * §4.1, decision 1). Bread comes from the market's Flour first, then from grain ground at home on hand querns;
   * what neither covers is eaten as pottage. 0.9: townspeople ate wheaten bread from the bakers (Dyer 2023).
   * Replaces the earlier `townFlourShare`, read from it on older stored settings.
   */
  townBreadDietShare: number;
  /** Grain one person grinds on a rotary hand quern in an hour, kg (§7.2; Peacock 2013: about 4 kg, coarse). */
  handQuernKgPerHour: number;
  /**
   * Where hand querns are forbidden (§4.2, decision 11; §12.3 for the countryside): nowhere; towns with mills whose
   * mill right a lord holds, and the countryside of markets whose centre's mill right a lord holds; or everywhere.
   */
  handQuernSuppression: HandQuernSuppressionMode;
  /**
   * Where querns are forbidden, the share of the households' quern grinding that goes on in secret (decision 11;
   * St Albans kept some 80 querns): of their home share (§14) and of the bread the mills could not grind.
   * 0.75 (grain-milling-methods.md §15): the ban takes a quarter of it, so the mills grind about 85% of the bread.
   * To be driven later by how far the people follow their rulers' rules.
   */
  handQuernSuppressedShare: number;
  /**
   * Townspeople a town needs to build a windmill or a horse mill (docs/plan/grain-milling-methods.md §10.2,
   * decision 3: the town's means at generation). Smaller towns keep a watermill where their river turns one and
   * grind the rest on querns. Provisional. Read when the towns' mills are planned.
   */
  millMinTownPeople: number;
  /**
   * Months of the market towns' bread the mills grind ahead (docs/plan/grain-milling-methods.md §11): a market's
   * Flour stock stops the mills at this many months of its towns' flour demand. 1: next month's bread. Earlier the
   * cap was three months of the mills' own capacity, which kept mills grinding past what the towns ate.
   */
  flourStockDemandMonths: number;
  /**
   * The year's mean windmill utilization below which a town builds no windmill (§10.2, decision 3): calm inland
   * basins and lee sides. Provisional. Read when the towns' mills are planned.
   */
  windmillMinMeanUtilization: number;
  /**
   * Share of an undetailed lord's purse its household spends each month at its seat town, split as the
   * Earl of Lancaster's household account of 1313-14 (docs/plan/lords-share.md §2.3). No source fixes
   * the pace; 0.25 keeps about four months of income in hand. 0 is the earlier rule: purses only fill.
   */
  lordPurseMonthlySpend: number;
  /**
   * Share of the rural households' cash income paid each month as rent and banalities to the lords
   * of their land (docs/plan/lords-share.md §2.2). 0.16: of the lords' third of rural income (Campbell
   * 2005), what is left after the demesne's profit and the tithe. 0 is the earlier rule: no rent.
   */
  lordsRentIncomeShare: number;
  /**
   * `on`: the farm families pay a tenth of the grain harvest to their market's parish, and the wax
   * tithe stops (it is part of the tithe). `off`: the earlier rule, the wax tithe only.
   */
  harvestTithe: HarvestTitheMode;
  /**
   * `kind`: a tenth of each harvest is set aside as grain before the families store or sell it; the
   * parish sells it to the market and its purse takes the price. `cash`: the families pay a tenth of
   * the harvest's value from their purse.
   */
  harvestTithePayment: HarvestTithePaymentMode;
  /**
   * Share of the harvest of the region's main staple set aside in kind for the lords of the land, who sell to the
   * market what it buys; the rest feeds their men in the villages (docs/plan/money-nengu-japan.md §3.1). 0: none.
   */
  landTaxHarvestShare: number;
  /**
   * Longest journey in days a great house carries ordinary wool cloth between markets (the day cap of
   * other goods is 50; docs/plan/wool-cloth-village-trade.md §9). 50 is the earlier rule.
   */
  woolClothMaxTradeDays: number;
  /**
   * Longest journey in days a great house carries ore and smelted metal between markets (the day cap of other goods
   * is 50; docs/plan/iron-supply.md §24 option R1). The shipment rule still keeps heavy iron off long land roads, so
   * the longer reach is by sea and river. 50 is the earlier rule.
   */
  metalMaxTradeDays: number;
  /**
   * Longest journey in days Charcoal is carried between markets (docs/plan/iron-distribution.md §5 J-1.6 step 2,
   * option L2a). Charcoal crumbles in the cart: an ironmaster sought not to carry it more than five miles (King, A
   * Gazetteer of the British Iron Industry), the Wealden furnaces coaled within three miles, and ten miles (16 km)
   * was a long haul even in 19th-century North America. 16 km is about half a day by cart, so at the default no
   * charcoal goes between markets; the furnaces buy Wood and coal it at the works instead.
   */
  charcoalMaxTradeDays: number;
  /**
   * Months of prices the annual crew review of mines, smelters and quarries hires at: the mean price ÷ base value
   * of the last this many production months (docs/plan/iron-supply.md §26.11). 1 is the earlier rule, the price of
   * the month the review falls in.
   */
  extractionHiringPriceMonths: number;
  /**
   * Months between the reviews of the mines' and smelters' crews (docs/plan/iron-distribution.md §5 J-1.6 step 2).
   * Reviewed only with the year, a mine that cut its crew for a glut of ore kept it cut for a year after its ore ran
   * out and its price rose to 2.4–2.7 times its value, and hired again a year late. The yearly review is not kept.
   */
  extractionCrewReviewMonths: number;
  /**
   * What a smelter's annual crew review looks at (docs/plan/iron-supply.md §26.13). `stockMonths`: the months of
   * demand its market's ingots stand at; `price`: the ingots' price ÷ base value (§26.8), which follows the units
   * sold rather than the stock, so the big piling markets kept their crews and the small ones cut theirs (§26.12).
   */
  smelterHiringBasis: HiringBasisMode;
  /** `stockMonths`: months of demand in the market's ingot stock up to which a smelter keeps its whole crew. */
  smelterHiringStockMonths: number;
  /**
   * `stockMonths`: months of demand in the market's ingot stock at which a smelter is down to its floor crew
   * (`MINE_MIN_HIRING_SHARE`); between this and `smelterHiringStockMonths` the crew falls in a straight line.
   */
  smelterHiringFloorStockMonths: number;
  /**
   * What a mine's annual crew review looks at for the ores it digs (docs/plan/iron-supply.md §26.15).
   * `stockMonths`: the months of demand its market's ore stands at; `price`: the ore's pithead price ÷ base value
   * (§26.7); `smelterCap`: the ore's price, but no more of the crew than the share the smelter on its deposit
   * hires (§26.19), the default: it cut the ore piled on all four test maps. Its other outputs (coal, salt,
   * sulphur...) are hired for by price in every mode. By ore stock the mines kept more men and ore piled as much or
   * more (§26.16).
   */
  mineHiringBasis: MineHiringBasisMode;
  /** `stockMonths`: months of demand in the market's ore stock up to which a mine keeps its whole crew. */
  mineHiringStockMonths: number;
  /** `stockMonths`: months of demand in the market's ore stock at which a mine is down to its floor crew. */
  mineHiringFloorStockMonths: number;
  /**
   * Longest journey in days a merchant house of each scale trades between markets (wool cloth and
   * high-value cargo of great houses aside). 12, 25 and 50 are the earlier rule (grain-price-integration.md §10).
   */
  localHouseMaxTradeDays: number;
  regionalHouseMaxTradeDays: number;
  majorHouseMaxTradeDays: number;
  /**
   * `on`: merchants order cloth, garments and blankets for short markets from towns with spare hands
   * where making and carrying them pays, on top of the towns' own caps (docs/plan/merchant-production-orders.md).
   * `off`: towns make only for their own market.
   */
  merchantProductionOrders: MerchantProductionOrderMode;
  /**
   * `on`: the farms of a market's pine forest burn its Tar up to its stock target and its towns do
   * not make it (docs/plan/forest-tar-kilns.md). `off`: the town workshops make it, as before.
   */
  forestTarKilns: ForestTarKilnMode;
  /** Most barrels of tar one pine-forest farm household burns in a year. */
  tarKilnBarrelsPerHousehold: number;
  /** Months of the market's Tar draw the kilns keep in its stock. */
  tarKilnReserveMonths: number;
  /**
   * `mineOwner`: each mine's royalty goes to its owner, set per mine, by default the ruler, or the
   * lord of the land where the capital is smaller than the mine's town (docs/plan/lords-domain.md §4.3).
   * `stateForm`: the earlier rule, the state treasury (the town in a republic or union).
   */
  mineRoyaltyOwner: MineRoyaltyOwnerMode;
  /** Share of a buying market's shortfall the merchants order each month. */
  merchantOrderShare: number;
  /** Share of a making market's spare town hands the orders may take. */
  merchantOrderLaborShare: number;
  /** Margin an order needs: the landed cost must stay below the buyer's price times one less this. */
  merchantOrderMinMargin: number;
  /**
   * Share of its towns' household cash a Monarchy at war takes in a year as the movables subsidy,
   * one twelfth a month (the urban tenth; docs/plan/workshop-toll-war-subsidy.md §2.2). 0 takes none.
   */
  warSubsidyUrbanShare: number;
  /** Share of its countryside's household cash taken the same way (the rural fifteenth). */
  warSubsidyRuralShare: number;
  /**
   * Share of a town's carried workshop profit paid each month to its households, out of what its
   * purse holds beyond two months of its craft spending (docs/plan/town-workshop-profit.md). 0 keeps it in the purse.
   */
  townWorkshopProfitShare: number;
  /** Months of its own use of a return good below which a port market takes it for its hides and tallow. */
  byproductReturnMonths: number;
  /** Months of its own use of hides and tallow a market keeps before the rest starts to spoil. */
  byproductKeepMonths: number;
  /** Share of the hides and tallow beyond that which spoil each month; 0 none, as before. */
  byproductExcessSpoil: number;
  /** `priceShare`: Wood and Peat each take a share of the heat by their price per heat; `cheapest`: all from the cheaper first. */
  fuelChoice: FuelChoiceMode;
  /** Exponent of the price per heat in `priceShare`: a fuel's share goes as price^-k. */
  fuelPriceElasticity: number;
  /** `yearlyAverage`: Peat cut to 6 months of the year's mean draw; `smoothedDraw`: of the last months' draw. */
  peatCutPlan: PeatCutPlanMode;
  /** `spend`: guilds spend part of their treasury above the working reserve on their town's households each month; `keep`: they keep it. */
  guildSurplusUse: GuildSurplusUseMode;
  /** `annual`: a town's treasury above its comfortable level goes to its market and State at the year's close; `monthly`: each month, before the market settles its consignments. */
  townSurplusSweep: TownSurplusSweepMode;
  cellCheeseSale: CellCheeseSaleMode;
  ruralDairyUse: RuralDairyUseMode;
  dairyDemand: DairyDemandMode;
  cheeseReferencePrice: CheeseReferencePriceMode;
  beddingCashReserve: BeddingCashReserveMode;
  stateReserveFloor: StateReserveFloorMode;
  stateReserveYears: number;
  stapleCarryoverMonths: number;
  /** Share of a town person's food taken as grain, ale not included (docs/plan/grain-ration-1300.md §3.1). */
  townGrainDietShare: number;
  stapleSeasonalRisePerMonth: number;
  ruralGoodsStockMonths: number;
  /** Garden ground a country person gives to flax for the family's linen (docs/plan/garden-flax-hemp.md §3.3). */
  gardenFibreSquareMetresPerPerson: number;
  /** Flax fibre a square metre of garden gives in a year, kg (same plan §3.2; provisional). */
  gardenFibreKgPerSquareMetre: number;
  /**
   * Wool wardrobes (a suit of tunic, hood and hose, 1.6 kg of cloth) an adult of an ordinary household wears out
   * in a year (docs/plan/per-person-needs.md §7.2, labor-per-good.md §8 item 2).
   */
  woolWardrobesPerAdultYear: number;
  /** Linen wardrobes (shirts and underclothes, 2.16 kg) an adult of an ordinary household wears out in a year. */
  linenWardrobesPerAdultYear: number;
  /** A child's new clothes over an adult's (size and hand-me-downs; per-person-needs.md §7.2). */
  childWardrobeFactor: number;
  /** A poor household's new clothes over an ordinary one's; its share is the town ale's untaxed share. */
  poorWardrobeFactor: number;
  /**
   * The part of the wool clothes the poorer households wear undyed (docs/plan/dyes-lead-pewter-1300.md
   * §2.3): 46% of the Midland holdings of 1279 were under a quarter virgate (Kosminsky), and the 1363
   * statute held such people to blanket and russet. Russet was cheaply dyed, so this is an upper bound.
   */
  undyedWoolWardrobeShare: number;
  /**
   * Sheep (goats included where they browse) a farming household keeps per rural inhabitant
   * (docs/plan/sheep-target-setting.md). 3.5, within England's 3.4-4.8 a head of c.1300 (Broadberry et al. 2010
   * Table 4, Allen 2005 Table 2), carries the homes' clothes of per-person-needs.md §7.2 without export
   * (labor-per-good.md §10.7). Was 1.3, the home clip of the earlier, smaller clothes.
   */
  sheepPerRuralPerson: number;
  /**
   * Range over which the sheep target is summed (docs/plan/sheep-target-setting.md §15-18). "province"
   * (the default) and "state" share the range's sheep target (farm and pastoral flocks) over its cells
   * by the grazing land the other herds leave, so flocks sit where the land is, as the large flocks of
   * c.1300 did on thinly peopled uplands and marshes; herds, pasture and herders stay in their cells.
   * "cell" keeps each cell's target in its own cell.
   */
  sheepTargetRange: SheepTargetRangeMode;
  /**
   * Whether a market's sheep target follows its wool price (docs/plan/wool-closed-market.md §2.1): `marketPrice`
   * moves a factor on it once a year, up when the year's wool was dear (over 1.1 of its value) and down when cheap
   * (under 0.9); `fixed` keeps the target as `sheepPerRuralPerson` sets it.
   */
  woolHerdBalance: WoolHerdBalanceMode;
  /** The most the wool herd factor moves in a year (provisional). */
  woolHerdAdjustPerYear: number;
  /**
   * A closed market's (no wool-export port) sheep at world birth: its people's wool need times this, over the clip
   * of its flocks at factor 1, sets its herd factor before the herds are placed (labor-per-good.md §10.20). The
   * share above 1 is for the town weavers and the neighbouring markets.
   */
  closedWoolHerdMargin: number;
  /** The lowest herd factor of a closed market (an open market keeps 0.5): the sheep kept for meat, milk and dung. */
  closedWoolHerdFactorMin: number;
  /**
   * Hectares of woad per thousand people where woad grows (docs/plan/dyes-lead-pewter-1300.md §9). 0.1
   * gives about the dyers' use at 4 sheep a rural person on the Britain maps; England imported most of its woad.
   */
  woadHectaresPerThousandPeople: number;
  /** Hybrid era-floor + technology progression scaling for livestock body size, yields and pasture, or fixed baseline settings. */
  livestockEraScaling: LivestockEraScalingMode;
  /** Starting era floor for hybrid livestock scaling: map HistoricalPeriod or an explicit raised tier floor. */
  livestockEraFloor: LivestockEraFloorMode;
  /** Dry matter a grazing animal eats a day, as a share of its live weight (docs/plan/sheep-target-setting.md §11). 2-3% is the usual range; 2% keeps a mature animal, 2.5% is the planning figure for grazing (University of Maryland Extension). */
  grazingDryMatterIntakeShare: number;
  /** Live weight of a sheep, kg. About 20 kg (44 lb) from sheep bones of 1220-1300 (La Poutre 2017, after Thomas et al.); sheep c.1600 were 60% heavier (Broadberry et al.). */
  sheepLiveWeightKg: number;
  /** Live weight of a goat, kg. 25 kg: about a sheep's size (model policy, no source found). */
  goatLiveWeightKg: number;
  /** Live weight of a head of cattle, kg. About 177 kg (390 lb), a bull from bones of 1220-1300, nine times a sheep (La Poutre 2017). */
  cattleLiveWeightKg: number;
  /** Live weight of a horse, kg. 300 kg: a pony of about 14 hands, the usual height of English horses of 1200-1350 by bones (Exeter Warhorse Project 2022); the weight is model policy. */
  horseLiveWeightKg: number;
  /** Share of a horse's dry-matter feed drawn from pasture and hay rather than fodder grain such as oats (docs/plan/sheep-target-setting.md §18). 0.6 gives ~1,643 kg DM/year at 300 kg, near cattle (1,615 kg) and Campbell (2000) livestock units (horse 1.0 vs mature cattle 1.2). */
  horsePastureFeedShare: number;
  /** Live weight of a camel, kg. 657 kg keeps the earlier 6,000 kg of feed a year at 2.5% (model policy). */
  camelLiveWeightKg: number;
  staplePriceCeiling: number;
  staplePriceFloor: number;
  stapleSurplusElasticity: number;
  /** Multiplier on the year-to-year harvest standard deviation; 0 makes every year normal (docs/plan/harvest-weather-variability.md §4.6). */
  harvestVariability: number;
  dairyTraditionSource: DairyTraditionSourceMode;
  /** Share of a guild's treasury above its working reserve spent in its town a month, with `guildSurplusUse` spend. */
  guildSpendRate: number;
  /** Months of a Guild Master's stipend a guild keeps before it spends the rest. */
  guildReserveMonths: number;
  candleDemand: CandleDemandMode;
  /** Where rural households make tallow candles when `candleDemand` is `everyone`. */
  ruralTallowCandles: RuralTallowCandlesMode;
  /** Kilograms of candles a person burns a year, with `candleDemand` everyone. */
  candleKgPerPerson: number;
  /** Kilograms of wax candles a person's parish burns a year, with `candleDemand` everyone. */
  waxCandleKgPerPerson: number;
  /** Village people dipping candles for each 1,000 farm people, counted in their market's towns. */
  ruralChandlersPerThousand: number;
  /** Craft wage as a multiple of the worker's own staple food bill (docs/plan/per-capita-income-scale.md). */
  wageSubsistenceMultiple: number;
  /** Adult work days to make cheese of one 1,000 L milk lot in its cell (docs/plan/dairy-supply-use.md §7). */
  cheeseMakingDaysPerMilkLot: number;
  /** Most of its own milk, as cheese, a farm family eats with `ruralDairyUse` eat; the rest it sells. */
  ruralCheeseEatShare: number;
  /** Half-life of the dairy tradition, years. */
  dairyTraditionHalfLifeYears: number;
  /** Most animal protein (meat, cheese, milk) a person eats a day, g; dairy demand above it is dropped. */
  animalProteinCapGramsPerDay: number;
  /** Share of a market's stored cheese lost a month in a temperate store, raised by warmth and damp. */
  cheeseStorageLossPerMonth: number;
  /** Own-price elasticity of cheese demand. */
  cheesePriceElasticity: number;
  surplusRuralWeight: number;
  /** Cash a market keeps before paying out its surplus, per member-town population point, as times the town working cash. */
  surplusReserveFactor: number;
  /**
   * Months ahead of its harvest buying a market keeps in cash before paying out its surplus: the
   * farmgate payments it made in those calendar months a year ago (docs/plan/harvest-cash-reserve.md).
   */
  harvestReserveMonths: number;
  /** Share of that payout the market's manager and rival merchants take as profit. */
  merchantProfitShare: number;
  merchantProfitUse: MerchantProfitUse;
  /** Years of living costs a market merchant keeps before spending the rest of its wealth. */
  merchantReserveYears: number;
  /** Reserve years by lifestyle tier, or five years for all but the merchants (docs/plan/character-reserve.md). */
  characterReserve: CharacterReserveMode;
  /** Years of living costs kept, with `characterReserve` byTier; below 0 counts as 0 until borrowing exists. */
  rulerReserveYears: number;
  officeReserveYears: number;
  commanderReserveYears: number;
  commonReserveYears: number;
  /** A dead character's unclaimed cash paid to their town's households, or kept (docs/plan/heirless-estates.md). */
  heirlessEstate: HeirlessEstateMode;
  /** Months an estate waits for a living child before it goes to the town. */
  estateClaimMonths: number;
  /** The revenue a state's court, officers and departments are budgeted from (docs/plan/state-budget-income.md). */
  stateBudgetIncome: StateBudgetIncomeMode;
  /** Guild masters in any craft whose workshops keep one, or smiths in every metallurgy town (docs/plan/guild-master-workshop.md). */
  guildMasterSeat: GuildMasterSeatMode;
  /** A guild master's income: a share of their workshops' margin, or the guild's fixed stipend. */
  guildMasterIncome: GuildMasterIncomeMode;
  /** Share of a domain's monthly craft margin at a Burg its guild master earns. */
  guildMasterWorkshopShare: number;
  /** Earnings, as a share of a master's living cost, under which a master gives up the office. */
  guildMasterRetireRatio: number;
};

export const DEFAULT_MARKET_SETTINGS: Readonly<MarketSettings> = {
  foundingSpacingFactor: 1,
  dissolveWealthShare: 0.2,
  dissolveMonths: 12,
  dissolveCargo: "windDown",
  hayTrade: "marketShortfall",
  hayPayment: "onCredit",
  craftSalePayment: "consignment",
  householdGoodsPayment: "countryside",
  freeGoodsTownPayment: "townTreasury",
  grainRepayment: "quarterDays",
  grainPurchaseCap: "harvestBridge",
  grainArbitrage: "merchants",
  grainDearthEmbargo: "on",
  grainVillageLimit: "exempt",
  grainTradeFinance: "consign",
  grainPriceDemand: "purse",
  grainUnpaidDemandMonths: 3,
  grainMerchantUnpaidLimit: 0.02,
  grainDebtRepayment: "shared",
  grainTownRelief: "off",
  grainChurchAlms: "parish",
  churchAlmsShare: 0.05,
  grainMerchantCreditBasis: "sales",
  grainReliefPriceMultiple: 1.5,
  grainMerchantCreditMonths: 3,
  grainTransitLossPerYear: 0.1,
  landFreightPercentPerKm: 0.25,
  seaFreightFactor: 0.05,
  riverFreightFactor: 0.2,
  ruralTownSpending: "need",
  ruralPurseMonths: 3,
  ruralGoodsCreditMonths: 2,
  townGoodsCreditMonths: 2,
  ruralSpendElasticityAbove: 1,
  ruralSpendElasticityBelow: 0.5,
  ruralTownServices: 1,
  ruralTownNeedStapleKg: 0,
  ruralTownPaymentShare: 0.3,
  ruralImputedRent: 0.1,
  farmToolShortfallLabour: 0.5,
  farmToolKgPerHectare: 0.1,
  ironToolsKnownDemandShare: 0.1,
  ironToolsDemonstratedDemandShare: 0.35,
  townToolsKgPerPerson: PER_PERSON_NEEDS.townTools.amount,
  townToolShortfallLabour: 0.5,
  townToolShortfallTechnique: 0.5,
  startToolsStockMonths: 12,
  startToolsTreasuryShare: 0.5,
  townLeadKgPerPerson: PER_PERSON_NEEDS.townLead.amount,
  parishLeadKgPerPerson: PER_PERSON_NEEDS.parishLead.amount,
  townMasonryKgPerPerson: PER_PERSON_NEEDS.townMasonry.amount,
  townPewterKgPerPerson: PER_PERSON_NEEDS.townPewter.amount,
  bronzeCastingsKgPerPerson: PER_PERSON_NEEDS.bronzeCastings.amount,
  armsKgPerSoldier: 10,
  militiaArmsKgPerPerson: PER_PERSON_NEEDS.militiaArms.amount,
  armsLifetimeYears: PER_PERSON_NEEDS.militiaArms.lifetimeYears,
  armsBuildUpYears: 10,
  harnessLifetimeYears: PER_PERSON_NEEDS.harness.lifetimeYears,
  saltImports: "shortfall",
  saltReserveMonths: 9,
  saltCreditMonths: 7,
  saltworksRentShare: 0.12,
  inlandHerbageSodium: 0.07,
  coastalHerbageSodium: 0.29,
  seaSprayDecayKm: 10,
  aridHerbageSodium: 0.2,
  saltLickShare: 0.5,
  livestockSaltReserveMonths: 0.5,
  saltMilkLoss: 0.3,
  saltMaxCarcassLoss: 0.1,
  saltBirthLoss: 0.3,
  saltCullThreshold: 0.5,
  saltDeathMonths: 6,
  footwearDemand: "everyone",
  footwearPairsPerPerson: PER_PERSON_NEEDS.footwear.amount,
  leatherGoodsShare: 0.5,
  summerHideLoss: 0.1,
  byproductFarmgate: "pay",
  herdOfftakeSpread: "toRenewal",
  hayPlanHerd: "wintered",
  urbanHarvestHelp: "cornAndHay",
  hayCatchUp: "aftermath",
  hayCatchUpMonths: 3,
  ruralWorkYear: "offField",
  ruralWorkDaysPerYear: 365,
  ruralChoreDaysPerAdult: 160,
  ruralRestDays: "byPeriod",
  grainFeed: "fodderGrains",
  feedShortfallResponse: "random",
  feedShortfallWorkShare: 0.5,
  feedShortfallTiming: "sameSummer",
  leanCondition: "carcass",
  leanReserveMonths: 2,
  leanMaxCarcassLoss: 0.25,
  leanRefeedShare: 0.3,
  leanCull: "unfed",
  leanCullThreshold: 0.25,
  leanDeaths: "die",
  feedCrisisBudget: "worth",
  leanMilkLoss: 0.5,
  feedCrisisCashShare: 0.15,
  fodderValue: "historical",
  ruralRestDaysCustom: 97,
  urbanHarvestHelpShare: 0.5,
  smithIronLaborDaysPerKg: 0.325,
  landedCostFloorMargin: 0.1,
  tailorLaborDaysPerWardrobe: 2.3,
  bootsLaborDaysPerPair: 0.25,
  spinningLaborDaysPerKg: 1.2,
  breadSellingLaborDaysPer100Kg: 1.25,
  aleSellingLaborDaysPer1000L: 10,
  barrelSellingLaborDaysPerBarrel: 0.25,
  clothesMendingLaborDaysPerWardrobe: 1.2,
  shoeMendingLaborDaysPerPair: 0.15,
  laundryOutsourcedShare: 0.1,
  laundryLaborDaysPerPiece: 0.22,
  barberLaborDaysPerVisit: 0.25,
  waterCarriedLitersPerPersonDay: PER_PERSON_NEEDS.carriedWater.amount,
  waterCarryingLaborDaysPer1000L: 2.8,
  portageLaborDaysPerTonne: 1.4,
  byproductPricing: "stockAndDemand",
  rawGoodDemand: "withProcessingUse",
  beeswaxPricing: "stockAndDemand",
  waxSurplus: "tithe",
  waxKeepMonths: 12,
  waxTitheRate: 0.1,
  ruralShoemakersPerThousand: 2,
  householdGoodValues: "historical",
  curryingTallowKgPerHide: 2,
  tallowLiveWeightShare: 0.029,
  sheepSalveTallowKg: 0.03,
  cartGreaseTallowKg: 1,
  oxCartGreaseTallowKg: 0.15,
  farmHarnessLeatherPerHead: 0.02,
  shipbuildingTallowPerTar: 0.5,
  fullingSoapBarrelsPerLot: 0.02,
  bellowsLeatherPerLot: 0.05,
  byproductPriceStockMonths: 4,
  urbanHouseholdReserveMonths: 6,
  byproductExport: "staple",
  byproductExportReserveMonths: 6,
  byproductExportShare: 0.2,
  beeswaxExport: "staple",
  woolExport: "barterAndCoin",
  woolExportPriceShare: 1,
  woolExportDomesticMonths: 12,
  homeWoolKeepMonths: 6,
  domesticTradeToll: 0.02,
  tradeBuyerCreditMonths: 1,
  craftSaleToll: 0.01,
  marketTollOwner: "marketOwner",
  millMultureShare: 0.0625,
  millSacksPerMonth: 110,
  millPlanSacksPerMonth: 73,
  villageBrookMinFlux: 20,
  millReplanTolerance: 0.15,
  homeQuernShare: 0.2,
  townBreadDietShare: 0.9,
  handQuernKgPerHour: 4,
  handQuernSuppression: "lordMills",
  handQuernSuppressedShare: 0.75,
  millMinTownPeople: 300,
  flourStockDemandMonths: 1,
  windmillMinMeanUtilization: 0.4,
  lordPurseMonthlySpend: 0.25,
  lordsRentIncomeShare: 0.16,
  harvestTithe: "on",
  harvestTithePayment: "kind",
  landTaxHarvestShare: 0,
  woolClothMaxTradeDays: 90,
  metalMaxTradeDays: 90,
  charcoalMaxTradeDays: 0.5,
  extractionHiringPriceMonths: 6,
  extractionCrewReviewMonths: 1,
  smelterHiringBasis: "stockMonths",
  smelterHiringStockMonths: 2,
  smelterHiringFloorStockMonths: 6,
  mineHiringBasis: "smelterCap",
  mineHiringStockMonths: 2,
  mineHiringFloorStockMonths: 6,
  localHouseMaxTradeDays: 12,
  regionalHouseMaxTradeDays: 25,
  majorHouseMaxTradeDays: 50,
  merchantProductionOrders: "on",
  forestTarKilns: "on",
  tarKilnBarrelsPerHousehold: 10,
  tarKilnReserveMonths: 3,
  mineRoyaltyOwner: "mineOwner",
  merchantOrderShare: 1,
  merchantOrderLaborShare: 0.5,
  merchantOrderMinMargin: 0.1,
  warSubsidyUrbanShare: 0.1,
  warSubsidyRuralShare: 0.067,
  townWorkshopProfitShare: 1,
  byproductReturnMonths: 3,
  byproductKeepMonths: 12,
  byproductExcessSpoil: 0.1,
  fuelChoice: "priceShare",
  fuelPriceElasticity: 4,
  peatCutPlan: "yearlyAverage",
  guildSurplusUse: "spend",
  townSurplusSweep: "monthly",
  cellCheeseSale: "allMilk",
  ruralDairyUse: "eat",
  dairyDemand: "tradition",
  cheeseReferencePrice: "productionCost",
  beddingCashReserve: "buyableWardrobes",
  stateReserveFloor: "incomeOnly",
  stateReserveYears: 0.75,
  stapleCarryoverMonths: 1,
  townGrainDietShare: 0.75,
  stapleSeasonalRisePerMonth: 0.025,
  ruralGoodsStockMonths: 2,
  gardenFibreSquareMetresPerPerson: 15,
  gardenFibreKgPerSquareMetre: 0.04,
  woolWardrobesPerAdultYear: PER_PERSON_NEEDS.woolClothing.amount,
  linenWardrobesPerAdultYear: PER_PERSON_NEEDS.linenClothing.amount,
  childWardrobeFactor: WARDROBE_CHILD_FACTOR,
  poorWardrobeFactor: WARDROBE_POOR_FACTOR,
  undyedWoolWardrobeShare: 0.45,
  // SHEEP_PER_RURAL_PERSON (livestockHerdTargetPolicy.ts).
  sheepPerRuralPerson: 3.5,
  sheepTargetRange: "province",
  woolHerdBalance: "marketPrice",
  woolHerdAdjustPerYear: 0.05,
  closedWoolHerdMargin: 1.1,
  closedWoolHerdFactorMin: 0.3,
  woadHectaresPerThousandPeople: 0.1,
  livestockEraScaling: "hybrid",
  livestockEraFloor: "byPeriod",
  grazingDryMatterIntakeShare: 0.025,
  sheepLiveWeightKg: 20,
  goatLiveWeightKg: 25,
  cattleLiveWeightKg: 177,
  horseLiveWeightKg: 300,
  horsePastureFeedShare: 0.6,
  camelLiveWeightKg: 657,
  staplePriceCeiling: 3,
  staplePriceFloor: 0.5,
  stapleSurplusElasticity: -0.5,
  harvestVariability: 1,
  dairyTraditionSource: "herdsAndPurchases",
  guildSpendRate: 0.08,
  guildReserveMonths: 1,
  candleDemand: "everyone",
  ruralTallowCandles: "homeDip",
  candleKgPerPerson: PER_PERSON_NEEDS.tallowCandles.amount,
  waxCandleKgPerPerson: PER_PERSON_NEEDS.waxCandles.amount,
  ruralChandlersPerThousand: 0.5,
  wageSubsistenceMultiple: 5,
  cheeseMakingDaysPerMilkLot: 10,
  ruralCheeseEatShare: 0.5,
  dairyTraditionHalfLifeYears: 10,
  animalProteinCapGramsPerDay: 30,
  cheeseStorageLossPerMonth: 0.02,
  cheesePriceElasticity: -0.8,
  surplusRuralWeight: 1,
  surplusReserveFactor: 0.25,
  harvestReserveMonths: 4,
  merchantProfitShare: 1 / 3,
  merchantProfitUse: "houseCapital",
  merchantReserveYears: 0.25,
  characterReserve: "byTier",
  rulerReserveYears: 0,
  officeReserveYears: 0.5,
  commanderReserveYears: 0,
  commonReserveYears: 0.25,
  heirlessEstate: "town",
  estateClaimMonths: 12,
  stateBudgetIncome: "allRevenue",
  guildMasterSeat: "byWorkshop",
  guildMasterIncome: "workshop",
  guildMasterWorkshopShare: 0.3,
  guildMasterRetireRatio: 0.5
};

/** The market settings whose defaults are a region's own needs, by the `setting` names of PER_PERSON_NEEDS. */
function getNeedSettings(needs: EconomyRegionData["needs"]): Partial<MarketSettings> {
  const settings: Record<string, number> = {};
  for (const [id, { amount, lifetimeYears }] of Object.entries(needs)) {
    const { setting, lifetimeSetting }: PerPersonNeed = PER_PERSON_NEEDS[id as PerPersonNeedId];
    if (setting && setting in DEFAULT_MARKET_SETTINGS) settings[setting] = amount;
    if (lifetimeSetting && lifetimeYears !== undefined) settings[lifetimeSetting] = lifetimeYears;
  }
  return settings;
}

const regionDefaults = new Map<EconomyRegionProfile, Readonly<MarketSettings>>();

/**
 * The settings a map starts from and falls back to: DEFAULT_MARKET_SETTINGS with the economy region's own
 * values over them (docs/plan/economy-region-profile.md §3.3). Read this, not the constant, for a live map.
 */
export function getDefaultMarketSettings(
  region: EconomyRegionProfile = getEconomyRegionProfile()
): Readonly<MarketSettings> {
  let defaults = regionDefaults.get(region);
  if (!defaults) {
    const { marketSettings, needs } = ECONOMY_REGION_DATA[region];
    defaults = Object.freeze({ ...DEFAULT_MARKET_SETTINGS, ...getNeedSettings(needs), ...marketSettings });
    regionDefaults.set(region, defaults);
  }
  return defaults;
}

export const MARKET_SETTING_LIMITS = {
  foundingSpacingFactor: { min: 0, max: 3, step: 0.05 },
  dissolveWealthShare: { min: 0, max: 1, step: 0.01 },
  dissolveMonths: { min: 1, max: 60, step: 1 },
  surplusRuralWeight: { min: 0, max: 1, step: 0.05 },
  surplusReserveFactor: { min: 0, max: 2, step: 0.05 },
  harvestReserveMonths: { min: 0, max: 12, step: 1 },
  merchantProfitShare: { min: 0, max: 1, step: 0.01 },
  merchantReserveYears: { min: -5, max: 10, step: 0.25 },
  rulerReserveYears: { min: -5, max: 10, step: 0.25 },
  officeReserveYears: { min: -5, max: 10, step: 0.25 },
  commanderReserveYears: { min: -5, max: 10, step: 0.25 },
  commonReserveYears: { min: -5, max: 10, step: 0.25 },
  estateClaimMonths: { min: 0, max: 120, step: 1 },
  guildMasterWorkshopShare: { min: 0, max: 1, step: 0.05 },
  guildMasterRetireRatio: { min: 0, max: 1, step: 0.05 },
  ruralPurseMonths: { min: 0.5, max: 24, step: 0.5 },
  ruralGoodsCreditMonths: { min: 0, max: 12, step: 0.5 },
  townGoodsCreditMonths: { min: 0, max: 12, step: 0.5 },
  ruralSpendElasticityAbove: { min: 0, max: 2, step: 0.05 },
  ruralSpendElasticityBelow: { min: 0, max: 2, step: 0.05 },
  ruralTownServices: { min: 0, max: 5, step: 0.05 },
  ruralTownNeedStapleKg: { min: 0, max: 100, step: 1 },
  ruralTownPaymentShare: { min: 0, max: 1, step: 0.05 },
  ruralImputedRent: { min: 0, max: 0.3, step: 0.01 },
  farmToolShortfallLabour: { min: 0, max: 2, step: 0.05 },
  farmToolKgPerHectare: { min: 0, max: 2, step: 0.01 },
  ironToolsKnownDemandShare: { min: 0, max: 1, step: 0.05 },
  ironToolsDemonstratedDemandShare: { min: 0, max: 1, step: 0.05 },
  townToolsKgPerPerson: { min: 0, max: 10, step: 0.1 },
  townToolShortfallLabour: { min: 0, max: 2, step: 0.05 },
  townToolShortfallTechnique: { min: 0, max: 1, step: 0.05 },
  startToolsStockMonths: { min: 0, max: 36, step: 1 },
  startToolsTreasuryShare: { min: 0, max: 5, step: 0.05 },
  townLeadKgPerPerson: { min: 0, max: 1, step: 0.05 },
  parishLeadKgPerPerson: { min: 0, max: 0.5, step: 0.01 },
  townMasonryKgPerPerson: { min: 0, max: 200, step: 1 },
  townPewterKgPerPerson: { min: 0, max: 0.5, step: 0.01 },
  bronzeCastingsKgPerPerson: { min: 0, max: 0.05, step: 0.001 },
  smithIronLaborDaysPerKg: { min: 0.1, max: 3, step: 0.005 },
  landedCostFloorMargin: { min: 0, max: 1, step: 0.01 },
  tailorLaborDaysPerWardrobe: { min: 0.5, max: 10, step: 0.1 },
  bootsLaborDaysPerPair: { min: 0.1, max: 2, step: 0.05 },
  spinningLaborDaysPerKg: { min: 0, max: 3, step: 0.05 },
  breadSellingLaborDaysPer100Kg: { min: 0, max: 5, step: 0.05 },
  aleSellingLaborDaysPer1000L: { min: 0, max: 40, step: 0.5 },
  barrelSellingLaborDaysPerBarrel: { min: 0, max: 2, step: 0.05 },
  clothesMendingLaborDaysPerWardrobe: { min: 0, max: 5, step: 0.1 },
  shoeMendingLaborDaysPerPair: { min: 0, max: 1, step: 0.01 },
  laundryOutsourcedShare: { min: 0, max: 1, step: 0.01 },
  laundryLaborDaysPerPiece: { min: 0, max: 1, step: 0.01 },
  barberLaborDaysPerVisit: { min: 0, max: 1, step: 0.01 },
  waterCarriedLitersPerPersonDay: { min: 0, max: 20, step: 0.1 },
  waterCarryingLaborDaysPer1000L: { min: 0, max: 20, step: 0.1 },
  portageLaborDaysPerTonne: { min: 0, max: 5, step: 0.05 },
  armsKgPerSoldier: { min: 0, max: 30, step: 0.5 },
  militiaArmsKgPerPerson: { min: 0, max: 0.5, step: 0.002 },
  armsLifetimeYears: { min: 5, max: 60, step: 1 },
  armsBuildUpYears: { min: 1, max: 30, step: 1 },
  harnessLifetimeYears: { min: 3, max: 30, step: 1 },
  saltReserveMonths: { min: 1, max: 12, step: 0.5 },
  saltCreditMonths: { min: 0, max: 12, step: 0.5 },
  saltworksRentShare: { min: 0, max: 0.3, step: 0.01 },
  inlandHerbageSodium: { min: 0.03, max: 0.2, step: 0.01 },
  coastalHerbageSodium: { min: 0.1, max: 0.5, step: 0.01 },
  seaSprayDecayKm: { min: 2, max: 40, step: 1 },
  aridHerbageSodium: { min: 0, max: 0.5, step: 0.01 },
  saltLickShare: { min: 0, max: 1, step: 0.05 },
  livestockSaltReserveMonths: { min: 0.1, max: 2, step: 0.1 },
  saltMilkLoss: { min: 0, max: 1, step: 0.05 },
  saltMaxCarcassLoss: { min: 0, max: 0.5, step: 0.01 },
  saltBirthLoss: { min: 0, max: 1, step: 0.05 },
  saltCullThreshold: { min: 0, max: 1, step: 0.05 },
  saltDeathMonths: { min: 1, max: 24, step: 1 },
  footwearPairsPerPerson: { min: 0, max: 4, step: 0.25 },
  leatherGoodsShare: { min: 0, max: 2, step: 0.05 },
  summerHideLoss: { min: 0, max: 0.5, step: 0.01 },
  urbanHarvestHelpShare: { min: 0, max: 1, step: 0.05 },
  hayCatchUpMonths: { min: 1, max: 4, step: 1 },
  ruralWorkDaysPerYear: { min: 140, max: 365, step: 5 },
  ruralChoreDaysPerAdult: { min: 0, max: 225, step: 5 },
  ruralRestDaysCustom: { min: 0, max: 150, step: 1 },
  feedShortfallWorkShare: { min: 0, max: 1, step: 0.05 },
  leanReserveMonths: { min: 0.5, max: 4, step: 0.5 },
  leanMaxCarcassLoss: { min: 0, max: 0.5, step: 0.05 },
  leanRefeedShare: { min: 0, max: 1, step: 0.05 },
  leanCullThreshold: { min: 0, max: 1, step: 0.05 },
  feedCrisisCashShare: { min: 0, max: 1, step: 0.05 },
  leanMilkLoss: { min: 0, max: 1, step: 0.05 },
  ruralShoemakersPerThousand: { min: 0, max: 10, step: 0.5 },
  candleKgPerPerson: { min: 0, max: 4, step: 0.25 },
  waxCandleKgPerPerson: { min: 0, max: 0.5, step: 0.01 },
  waxKeepMonths: { min: 0, max: 60, step: 1 },
  waxTitheRate: { min: 0, max: 0.5, step: 0.01 },
  curryingTallowKgPerHide: { min: 0, max: 6, step: 0.25 },
  tallowLiveWeightShare: { min: 0, max: 0.06, step: 0.001 },
  sheepSalveTallowKg: { min: 0, max: 0.2, step: 0.01 },
  cartGreaseTallowKg: { min: 0, max: 5, step: 0.1 },
  oxCartGreaseTallowKg: { min: 0, max: 2, step: 0.05 },
  farmHarnessLeatherPerHead: { min: 0, max: 0.2, step: 0.01 },
  shipbuildingTallowPerTar: { min: 0, max: 3, step: 0.1 },
  fullingSoapBarrelsPerLot: { min: 0, max: 0.2, step: 0.005 },
  bellowsLeatherPerLot: { min: 0, max: 0.5, step: 0.01 },
  byproductPriceStockMonths: { min: 1, max: 24, step: 1 },
  urbanHouseholdReserveMonths: { min: 0, max: 12, step: 0.5 },
  byproductExportReserveMonths: { min: 0, max: 36, step: 1 },
  byproductExportShare: { min: 0, max: 1, step: 0.05 },
  byproductReturnMonths: { min: 0, max: 12, step: 0.5 },
  woolExportPriceShare: { min: 0.5, max: 1.5, step: 0.05 },
  woolExportDomesticMonths: { min: 0, max: 24, step: 1 },
  homeWoolKeepMonths: { min: 0, max: 12, step: 1 },
  domesticTradeToll: { min: 0, max: 0.25, step: 0.005 },
  tradeBuyerCreditMonths: { min: 0, max: 6, step: 0.25 },
  craftSaleToll: { min: 0, max: 0.25, step: 0.005 },
  millMultureShare: { min: 0, max: 0.125, step: 0.0025 },
  millSacksPerMonth: { min: 1, max: 300, step: 1 },
  millPlanSacksPerMonth: { min: 1, max: 300, step: 1 },
  villageBrookMinFlux: { min: 2, max: 30, step: 1 },
  millReplanTolerance: { min: 0, max: 1, step: 0.05 },
  homeQuernShare: { min: 0, max: 1, step: 0.05 },
  townBreadDietShare: { min: 0, max: 1, step: 0.05 },
  handQuernKgPerHour: { min: 2, max: 5, step: 0.5 },
  handQuernSuppressedShare: { min: 0, max: 1, step: 0.05 },
  millMinTownPeople: { min: 0, max: 5000, step: 50 },
  flourStockDemandMonths: { min: 0.5, max: 6, step: 0.5 },
  windmillMinMeanUtilization: { min: 0, max: 1, step: 0.05 },
  lordPurseMonthlySpend: { min: 0, max: 1, step: 0.05 },
  lordsRentIncomeShare: { min: 0, max: 0.5, step: 0.01 },
  landTaxHarvestShare: { min: 0, max: 0.7, step: 0.01 },
  woolClothMaxTradeDays: { min: 25, max: 120, step: 5 },
  metalMaxTradeDays: { min: 25, max: 150, step: 5 },
  charcoalMaxTradeDays: { min: 0.5, max: 5, step: 0.5 },
  extractionHiringPriceMonths: { min: 1, max: 12, step: 1 },
  extractionCrewReviewMonths: { min: 1, max: 6, step: 1 },
  smelterHiringStockMonths: { min: 0.5, max: 12, step: 0.5 },
  smelterHiringFloorStockMonths: { min: 1, max: 36, step: 1 },
  mineHiringStockMonths: { min: 0.5, max: 12, step: 0.5 },
  mineHiringFloorStockMonths: { min: 1, max: 36, step: 1 },
  grainMerchantCreditMonths: { min: 0, max: 12, step: 0.5 },
  grainUnpaidDemandMonths: { min: 1, max: 12, step: 1 },
  grainMerchantUnpaidLimit: { min: 0.01, max: 1, step: 0.01 },
  grainReliefPriceMultiple: { min: 1, max: 3, step: 0.05 },
  churchAlmsShare: { min: 0, max: 0.33, step: 0.01 },
  grainTransitLossPerYear: { min: 0, max: 0.3, step: 0.01 },
  landFreightPercentPerKm: { min: 0.02, max: 1, step: 0.01 },
  seaFreightFactor: { min: 0.01, max: 0.5, step: 0.01 },
  riverFreightFactor: { min: 0.05, max: 1, step: 0.01 },
  localHouseMaxTradeDays: { min: 4, max: 40, step: 1 },
  regionalHouseMaxTradeDays: { min: 8, max: 80, step: 1 },
  majorHouseMaxTradeDays: { min: 20, max: 150, step: 5 },
  merchantOrderShare: { min: 0, max: 2, step: 0.05 },
  merchantOrderLaborShare: { min: 0, max: 1, step: 0.05 },
  merchantOrderMinMargin: { min: 0, max: 0.5, step: 0.01 },
  warSubsidyUrbanShare: { min: 0, max: 0.5, step: 0.001 },
  warSubsidyRuralShare: { min: 0, max: 0.5, step: 0.001 },
  townWorkshopProfitShare: { min: 0, max: 1, step: 0.05 },
  byproductKeepMonths: { min: 0, max: 60, step: 1 },
  byproductExcessSpoil: { min: 0, max: 0.5, step: 0.01 },
  fuelPriceElasticity: { min: 1, max: 20, step: 1 },
  guildSpendRate: { min: 0, max: 0.5, step: 0.01 },
  guildReserveMonths: { min: 0, max: 24, step: 1 },
  tarKilnBarrelsPerHousehold: { min: 0, max: 120, step: 1 },
  tarKilnReserveMonths: { min: 0, max: 12, step: 0.5 },
  ruralChandlersPerThousand: { min: 0, max: 5, step: 0.1 },
  wageSubsistenceMultiple: { min: 1.5, max: 16, step: 0.5 },
  cheeseMakingDaysPerMilkLot: { min: 1, max: 60, step: 1 },
  ruralCheeseEatShare: { min: 0, max: 1, step: 0.05 },
  dairyTraditionHalfLifeYears: { min: 1, max: 50, step: 1 },
  animalProteinCapGramsPerDay: { min: 5, max: 80, step: 1 },
  cheeseStorageLossPerMonth: { min: 0, max: 0.1, step: 0.005 },
  stateReserveYears: { min: 0.25, max: 3, step: 0.25 },
  stapleCarryoverMonths: { min: 0, max: 6, step: 0.5 },
  townGrainDietShare: { min: 0.6, max: 0.8, step: 0.05 },
  stapleSeasonalRisePerMonth: { min: 0, max: 0.06, step: 0.005 },
  ruralGoodsStockMonths: { min: 0.5, max: 12, step: 0.5 },
  gardenFibreSquareMetresPerPerson: { min: 0, max: 60, step: 1 },
  gardenFibreKgPerSquareMetre: { min: 0.01, max: 0.1, step: 0.005 },
  woolWardrobesPerAdultYear: { min: 0.05, max: 2, step: 0.01 },
  linenWardrobesPerAdultYear: { min: 0, max: 2, step: 0.01 },
  childWardrobeFactor: { min: 0, max: 1, step: 0.05 },
  poorWardrobeFactor: { min: 0, max: 1, step: 0.05 },
  undyedWoolWardrobeShare: { min: 0, max: 1, step: 0.05 },
  sheepPerRuralPerson: { min: 0.5, max: 6, step: 0.1 },
  woolHerdAdjustPerYear: { min: 0, max: 0.2, step: 0.01 },
  closedWoolHerdMargin: { min: 1, max: 2, step: 0.05 },
  closedWoolHerdFactorMin: { min: 0.05, max: 0.5, step: 0.05 },
  woadHectaresPerThousandPeople: { min: 0, max: 1, step: 0.01 },
  grazingDryMatterIntakeShare: { min: 0.015, max: 0.04, step: 0.001 },
  sheepLiveWeightKg: { min: 10, max: 80, step: 1 },
  goatLiveWeightKg: { min: 10, max: 80, step: 1 },
  cattleLiveWeightKg: { min: 80, max: 700, step: 1 },
  horseLiveWeightKg: { min: 150, max: 800, step: 10 },
  horsePastureFeedShare: { min: 0.2, max: 1, step: 0.05 },
  camelLiveWeightKg: { min: 300, max: 900, step: 1 },
  staplePriceCeiling: { min: 1.5, max: 6, step: 0.1 },
  staplePriceFloor: { min: 0.2, max: 1, step: 0.05 },
  stapleSurplusElasticity: { min: -2, max: -0.1, step: 0.05 },
  harvestVariability: { min: 0, max: 2, step: 0.1 },
  cheesePriceElasticity: { min: -2, max: 0, step: 0.1 }
} as const;

type NumericMarketSetting = keyof typeof MARKET_SETTING_LIMITS;

const cargoMode = (value: unknown): MarketDissolveCargoMode =>
  MARKET_DISSOLVE_CARGO_MODES.includes(value as MarketDissolveCargoMode)
    ? (value as MarketDissolveCargoMode)
    : getDefaultMarketSettings().dissolveCargo;

const hayTradeMode = (value: unknown): HayTradeMode =>
  HAY_TRADE_MODES.includes(value as HayTradeMode) ? (value as HayTradeMode) : getDefaultMarketSettings().hayTrade;

const profitUse = (value: unknown): MerchantProfitUse =>
  MERCHANT_PROFIT_USES.includes(value as MerchantProfitUse)
    ? (value as MerchantProfitUse)
    : getDefaultMarketSettings().merchantProfitUse;

const hayPaymentMode = (value: unknown): HayPaymentMode =>
  HAY_PAYMENT_MODES.includes(value as HayPaymentMode)
    ? (value as HayPaymentMode)
    : getDefaultMarketSettings().hayPayment;

const craftSalePaymentMode = (value: unknown): CraftSalePaymentMode =>
  CRAFT_SALE_PAYMENT_MODES.includes(value as CraftSalePaymentMode)
    ? (value as CraftSalePaymentMode)
    : getDefaultMarketSettings().craftSalePayment;

const householdGoodsPaymentMode = (value: unknown): HouseholdGoodsPaymentMode =>
  HOUSEHOLD_GOODS_PAYMENT_MODES.includes(value as HouseholdGoodsPaymentMode)
    ? (value as HouseholdGoodsPaymentMode)
    : getDefaultMarketSettings().householdGoodsPayment;

const freeGoodsTownPaymentMode = (value: unknown): FreeGoodsTownPaymentMode =>
  FREE_GOODS_TOWN_PAYMENT_MODES.includes(value as FreeGoodsTownPaymentMode)
    ? (value as FreeGoodsTownPaymentMode)
    : getDefaultMarketSettings().freeGoodsTownPayment;

const grainArbitrageMode = (value: unknown): GrainArbitrageMode =>
  GRAIN_ARBITRAGE_MODES.includes(value as GrainArbitrageMode)
    ? (value as GrainArbitrageMode)
    : getDefaultMarketSettings().grainArbitrage;

const grainMerchantCreditBasis = (value: unknown): GrainMerchantCreditBasis =>
  GRAIN_MERCHANT_CREDIT_BASES.includes(value as GrainMerchantCreditBasis)
    ? (value as GrainMerchantCreditBasis)
    : getDefaultMarketSettings().grainMerchantCreditBasis;
const grainChurchAlmsMode = (value: unknown): GrainChurchAlmsMode =>
  GRAIN_CHURCH_ALMS_MODES.includes(value as GrainChurchAlmsMode)
    ? (value as GrainChurchAlmsMode)
    : getDefaultMarketSettings().grainChurchAlms;
const handQuernSuppressionMode = (value: unknown): HandQuernSuppressionMode =>
  HAND_QUERN_SUPPRESSION_MODES.includes(value as HandQuernSuppressionMode)
    ? (value as HandQuernSuppressionMode)
    : getDefaultMarketSettings().handQuernSuppression;
const grainTownReliefMode = (value: unknown): GrainTownReliefMode =>
  GRAIN_TOWN_RELIEF_MODES.includes(value as GrainTownReliefMode)
    ? (value as GrainTownReliefMode)
    : getDefaultMarketSettings().grainTownRelief;
const grainDebtRepaymentMode = (value: unknown): GrainDebtRepaymentMode =>
  GRAIN_DEBT_REPAYMENT_MODES.includes(value as GrainDebtRepaymentMode)
    ? (value as GrainDebtRepaymentMode)
    : getDefaultMarketSettings().grainDebtRepayment;
const grainTradeFinanceMode = (value: unknown): GrainTradeFinanceMode =>
  GRAIN_TRADE_FINANCE_MODES.includes(value as GrainTradeFinanceMode)
    ? (value as GrainTradeFinanceMode)
    : getDefaultMarketSettings().grainTradeFinance;
const grainPriceDemandMode = (value: unknown): GrainPriceDemandMode =>
  GRAIN_PRICE_DEMAND_MODES.includes(value as GrainPriceDemandMode)
    ? (value as GrainPriceDemandMode)
    : getDefaultMarketSettings().grainPriceDemand;
const grainVillageLimitMode = (value: unknown): GrainVillageLimitMode =>
  GRAIN_VILLAGE_LIMIT_MODES.includes(value as GrainVillageLimitMode)
    ? (value as GrainVillageLimitMode)
    : getDefaultMarketSettings().grainVillageLimit;
const grainDearthEmbargoMode = (value: unknown): GrainDearthEmbargoMode =>
  GRAIN_DEARTH_EMBARGO_MODES.includes(value as GrainDearthEmbargoMode)
    ? (value as GrainDearthEmbargoMode)
    : getDefaultMarketSettings().grainDearthEmbargo;

const grainPurchaseCapMode = (value: unknown): GrainPurchaseCapMode =>
  GRAIN_PURCHASE_CAP_MODES.includes(value as GrainPurchaseCapMode)
    ? (value as GrainPurchaseCapMode)
    : getDefaultMarketSettings().grainPurchaseCap;

const grainRepaymentMode = (value: unknown): GrainRepaymentMode =>
  GRAIN_REPAYMENT_MODES.includes(value as GrainRepaymentMode)
    ? (value as GrainRepaymentMode)
    : getDefaultMarketSettings().grainRepayment;

const ruralTownSpendingMode = (value: unknown): RuralTownSpendingMode =>
  RURAL_TOWN_SPENDING_MODES.includes(value as RuralTownSpendingMode)
    ? (value as RuralTownSpendingMode)
    : getDefaultMarketSettings().ruralTownSpending;

const saltImportMode = (value: unknown): SaltImportMode =>
  SALT_IMPORT_MODES.includes(value as SaltImportMode)
    ? (value as SaltImportMode)
    : getDefaultMarketSettings().saltImports;

const footwearDemandMode = (value: unknown): FootwearDemandMode =>
  FOOTWEAR_DEMAND_MODES.includes(value as FootwearDemandMode)
    ? (value as FootwearDemandMode)
    : getDefaultMarketSettings().footwearDemand;

const householdGoodValueMode = (value: unknown): HouseholdGoodValueMode =>
  HOUSEHOLD_GOOD_VALUE_MODES.includes(value as HouseholdGoodValueMode)
    ? (value as HouseholdGoodValueMode)
    : getDefaultMarketSettings().householdGoodValues;

const byproductExportMode = (
  value: unknown,
  key: "byproductExport" | "beeswaxExport" = "byproductExport"
): ByproductExportMode =>
  BYPRODUCT_EXPORT_MODES.includes(value as ByproductExportMode)
    ? (value as ByproductExportMode)
    : getDefaultMarketSettings()[key];

/** A saved `staple` (the coin wool export, now removed) is read as `barter`: the same sale, paid in return goods. */
const woolExportMode = (value: unknown): WoolExportMode => {
  if (value === "staple") return "barter";
  return WOOL_EXPORT_MODES.includes(value as WoolExportMode)
    ? (value as WoolExportMode)
    : getDefaultMarketSettings().woolExport;
};

const fuelChoiceMode = (value: unknown): FuelChoiceMode =>
  FUEL_CHOICE_MODES.includes(value as FuelChoiceMode)
    ? (value as FuelChoiceMode)
    : getDefaultMarketSettings().fuelChoice;

const peatCutPlanMode = (value: unknown): PeatCutPlanMode =>
  PEAT_CUT_PLAN_MODES.includes(value as PeatCutPlanMode)
    ? (value as PeatCutPlanMode)
    : getDefaultMarketSettings().peatCutPlan;

const cellCheeseSaleMode = (value: unknown): CellCheeseSaleMode =>
  CELL_CHEESE_SALE_MODES.includes(value as CellCheeseSaleMode)
    ? (value as CellCheeseSaleMode)
    : getDefaultMarketSettings().cellCheeseSale;
const dairyTraditionSourceMode = (value: unknown): DairyTraditionSourceMode =>
  DAIRY_TRADITION_SOURCE_MODES.includes(value as DairyTraditionSourceMode)
    ? (value as DairyTraditionSourceMode)
    : getDefaultMarketSettings().dairyTraditionSource;
const stateReserveFloorMode = (value: unknown): StateReserveFloorMode =>
  STATE_RESERVE_FLOOR_MODES.includes(value as StateReserveFloorMode)
    ? (value as StateReserveFloorMode)
    : getDefaultMarketSettings().stateReserveFloor;
const beddingCashReserveMode = (value: unknown): BeddingCashReserveMode =>
  BEDDING_CASH_RESERVE_MODES.includes(value as BeddingCashReserveMode)
    ? (value as BeddingCashReserveMode)
    : getDefaultMarketSettings().beddingCashReserve;
const cheeseReferencePriceMode = (value: unknown): CheeseReferencePriceMode =>
  CHEESE_REFERENCE_PRICE_MODES.includes(value as CheeseReferencePriceMode)
    ? (value as CheeseReferencePriceMode)
    : getDefaultMarketSettings().cheeseReferencePrice;
const dairyDemandMode = (value: unknown): DairyDemandMode =>
  DAIRY_DEMAND_MODES.includes(value as DairyDemandMode)
    ? (value as DairyDemandMode)
    : getDefaultMarketSettings().dairyDemand;
const ruralDairyUseMode = (value: unknown): RuralDairyUseMode =>
  RURAL_DAIRY_USE_MODES.includes(value as RuralDairyUseMode)
    ? (value as RuralDairyUseMode)
    : getDefaultMarketSettings().ruralDairyUse;
const guildSurplusUseMode = (value: unknown): GuildSurplusUseMode =>
  GUILD_SURPLUS_USE_MODES.includes(value as GuildSurplusUseMode)
    ? (value as GuildSurplusUseMode)
    : getDefaultMarketSettings().guildSurplusUse;
const townSurplusSweepMode = (value: unknown): TownSurplusSweepMode =>
  TOWN_SURPLUS_SWEEP_MODES.includes(value as TownSurplusSweepMode)
    ? (value as TownSurplusSweepMode)
    : getDefaultMarketSettings().townSurplusSweep;

const candleDemandMode = (value: unknown): CandleDemandMode =>
  CANDLE_DEMAND_MODES.includes(value as CandleDemandMode)
    ? (value as CandleDemandMode)
    : getDefaultMarketSettings().candleDemand;

const ruralTallowCandlesMode = (value: unknown): RuralTallowCandlesMode =>
  RURAL_TALLOW_CANDLES_MODES.includes(value as RuralTallowCandlesMode)
    ? (value as RuralTallowCandlesMode)
    : getDefaultMarketSettings().ruralTallowCandles;

const byproductPricingMode = (
  value: unknown,
  key: "byproductPricing" | "beeswaxPricing" = "byproductPricing"
): ByproductPricingMode =>
  BYPRODUCT_PRICING_MODES.includes(value as ByproductPricingMode)
    ? (value as ByproductPricingMode)
    : getDefaultMarketSettings()[key];

const marketTollOwnerMode = (value: unknown): MarketTollOwnerMode =>
  MARKET_TOLL_OWNER_MODES.includes(value as MarketTollOwnerMode)
    ? (value as MarketTollOwnerMode)
    : getDefaultMarketSettings().marketTollOwner;

const harvestTitheMode = (value: unknown): HarvestTitheMode =>
  HARVEST_TITHE_MODES.includes(value as HarvestTitheMode)
    ? (value as HarvestTitheMode)
    : getDefaultMarketSettings().harvestTithe;

const harvestTithePaymentMode = (value: unknown): HarvestTithePaymentMode =>
  HARVEST_TITHE_PAYMENT_MODES.includes(value as HarvestTithePaymentMode)
    ? (value as HarvestTithePaymentMode)
    : getDefaultMarketSettings().harvestTithePayment;

const mineRoyaltyOwnerMode = (value: unknown): MineRoyaltyOwnerMode =>
  MINE_ROYALTY_OWNER_MODES.includes(value as MineRoyaltyOwnerMode)
    ? (value as MineRoyaltyOwnerMode)
    : getDefaultMarketSettings().mineRoyaltyOwner;

const merchantProductionOrderMode = (value: unknown): MerchantProductionOrderMode =>
  MERCHANT_PRODUCTION_ORDER_MODES.includes(value as MerchantProductionOrderMode)
    ? (value as MerchantProductionOrderMode)
    : getDefaultMarketSettings().merchantProductionOrders;

const forestTarKilnMode = (value: unknown): ForestTarKilnMode =>
  FOREST_TAR_KILN_MODES.includes(value as ForestTarKilnMode)
    ? (value as ForestTarKilnMode)
    : getDefaultMarketSettings().forestTarKilns;

const hiringBasisMode = (value: unknown, fallback: HiringBasisMode): HiringBasisMode =>
  HIRING_BASIS_MODES.includes(value as HiringBasisMode) ? (value as HiringBasisMode) : fallback;
const mineHiringBasisMode = (value: unknown): MineHiringBasisMode =>
  MINE_HIRING_BASIS_MODES.includes(value as MineHiringBasisMode)
    ? (value as MineHiringBasisMode)
    : getDefaultMarketSettings().mineHiringBasis;
const rawGoodDemandMode = (value: unknown): RawGoodDemandMode =>
  RAW_GOOD_DEMAND_MODES.includes(value as RawGoodDemandMode)
    ? (value as RawGoodDemandMode)
    : getDefaultMarketSettings().rawGoodDemand;

const characterReserveMode = (value: unknown): CharacterReserveMode =>
  CHARACTER_RESERVE_MODES.includes(value as CharacterReserveMode)
    ? (value as CharacterReserveMode)
    : getDefaultMarketSettings().characterReserve;

const hayCatchUpMode = (value: unknown): HayCatchUpMode =>
  HAY_CATCH_UP_MODES.includes(value as HayCatchUpMode)
    ? (value as HayCatchUpMode)
    : getDefaultMarketSettings().hayCatchUp;
const ruralWorkYearMode = (value: unknown): RuralWorkYearMode =>
  RURAL_WORK_YEAR_MODES.includes(value as RuralWorkYearMode)
    ? (value as RuralWorkYearMode)
    : getDefaultMarketSettings().ruralWorkYear;
const grainFeedMode = (value: unknown): GrainFeedMode =>
  GRAIN_FEED_MODES.includes(value as GrainFeedMode) ? (value as GrainFeedMode) : getDefaultMarketSettings().grainFeed;
const feedShortfallResponseMode = (value: unknown): FeedShortfallResponseMode =>
  FEED_SHORTFALL_RESPONSE_MODES.includes(value as FeedShortfallResponseMode)
    ? (value as FeedShortfallResponseMode)
    : getDefaultMarketSettings().feedShortfallResponse;
const feedShortfallTimingMode = (value: unknown): FeedShortfallTimingMode =>
  FEED_SHORTFALL_TIMING_MODES.includes(value as FeedShortfallTimingMode)
    ? (value as FeedShortfallTimingMode)
    : getDefaultMarketSettings().feedShortfallTiming;
const leanConditionMode = (value: unknown): LeanConditionMode =>
  LEAN_CONDITION_MODES.includes(value as LeanConditionMode)
    ? (value as LeanConditionMode)
    : getDefaultMarketSettings().leanCondition;
const leanCullMode = (value: unknown): LeanCullMode =>
  LEAN_CULL_MODES.includes(value as LeanCullMode) ? (value as LeanCullMode) : getDefaultMarketSettings().leanCull;
const leanDeathMode = (value: unknown): LeanDeathMode =>
  LEAN_DEATH_MODES.includes(value as LeanDeathMode) ? (value as LeanDeathMode) : getDefaultMarketSettings().leanDeaths;
const feedCrisisBudgetMode = (value: unknown): FeedCrisisBudgetMode =>
  FEED_CRISIS_BUDGET_MODES.includes(value as FeedCrisisBudgetMode)
    ? (value as FeedCrisisBudgetMode)
    : getDefaultMarketSettings().feedCrisisBudget;
const fodderValueMode = (value: unknown): FodderValueMode =>
  FODDER_VALUE_MODES.includes(value as FodderValueMode)
    ? (value as FodderValueMode)
    : getDefaultMarketSettings().fodderValue;
const ruralRestDaysMode = (value: unknown): RuralRestDaysMode =>
  RURAL_REST_DAYS_MODES.includes(value as RuralRestDaysMode)
    ? (value as RuralRestDaysMode)
    : getDefaultMarketSettings().ruralRestDays;
const urbanHarvestHelpMode = (value: unknown): UrbanHarvestHelpMode =>
  URBAN_HARVEST_HELP_MODES.includes(value as UrbanHarvestHelpMode)
    ? (value as UrbanHarvestHelpMode)
    : getDefaultMarketSettings().urbanHarvestHelp;

const hayPlanHerdMode = (value: unknown): HayPlanHerdMode =>
  HAY_PLAN_HERD_MODES.includes(value as HayPlanHerdMode)
    ? (value as HayPlanHerdMode)
    : getDefaultMarketSettings().hayPlanHerd;

const woolHerdBalanceMode = (value: unknown): WoolHerdBalanceMode =>
  WOOL_HERD_BALANCE_MODES.includes(value as WoolHerdBalanceMode)
    ? (value as WoolHerdBalanceMode)
    : getDefaultMarketSettings().woolHerdBalance;

const sheepTargetRangeMode = (value: unknown): SheepTargetRangeMode =>
  SHEEP_TARGET_RANGE_MODES.includes(value as SheepTargetRangeMode)
    ? (value as SheepTargetRangeMode)
    : getDefaultMarketSettings().sheepTargetRange;

const livestockEraScalingMode = (value: unknown): LivestockEraScalingMode =>
  LIVESTOCK_ERA_SCALING_MODES.includes(value as LivestockEraScalingMode)
    ? (value as LivestockEraScalingMode)
    : getDefaultMarketSettings().livestockEraScaling;

const livestockEraFloorMode = (value: unknown): LivestockEraFloorMode =>
  LIVESTOCK_ERA_FLOOR_MODES.includes(value as LivestockEraFloorMode)
    ? (value as LivestockEraFloorMode)
    : getDefaultMarketSettings().livestockEraFloor;

const herdOfftakeSpreadMode = (value: unknown): HerdOfftakeSpreadMode =>
  HERD_OFFTAKE_SPREAD_MODES.includes(value as HerdOfftakeSpreadMode)
    ? (value as HerdOfftakeSpreadMode)
    : getDefaultMarketSettings().herdOfftakeSpread;

const byproductFarmgateMode = (value: unknown): ByproductFarmgateMode =>
  BYPRODUCT_FARMGATE_MODES.includes(value as ByproductFarmgateMode)
    ? (value as ByproductFarmgateMode)
    : getDefaultMarketSettings().byproductFarmgate;

const heirlessEstateMode = (value: unknown): HeirlessEstateMode =>
  HEIRLESS_ESTATE_MODES.includes(value as HeirlessEstateMode)
    ? (value as HeirlessEstateMode)
    : getDefaultMarketSettings().heirlessEstate;

const stateBudgetIncomeMode = (value: unknown): StateBudgetIncomeMode =>
  STATE_BUDGET_INCOME_MODES.includes(value as StateBudgetIncomeMode)
    ? (value as StateBudgetIncomeMode)
    : getDefaultMarketSettings().stateBudgetIncome;

const guildMasterSeatMode = (value: unknown): GuildMasterSeatMode =>
  GUILD_MASTER_SEAT_MODES.includes(value as GuildMasterSeatMode)
    ? (value as GuildMasterSeatMode)
    : getDefaultMarketSettings().guildMasterSeat;

const guildMasterIncomeMode = (value: unknown): GuildMasterIncomeMode =>
  GUILD_MASTER_INCOME_MODES.includes(value as GuildMasterIncomeMode)
    ? (value as GuildMasterIncomeMode)
    : getDefaultMarketSettings().guildMasterIncome;

const waxSurplusMode = (value: unknown): WaxSurplusMode =>
  WAX_SURPLUS_MODES.includes(value as WaxSurplusMode)
    ? (value as WaxSurplusMode)
    : getDefaultMarketSettings().waxSurplus;

const clamp = (key: NumericMarketSetting, value: unknown): number => {
  const { min, max, step } = MARKET_SETTING_LIMITS[key];
  if (typeof value !== "number" || !Number.isFinite(value)) return getDefaultMarketSettings()[key];
  const clamped = Math.max(min, Math.min(max, value));
  return step === 1 ? Math.round(clamped) : clamped;
};

/** The stored text and the economy region the cached settings were read from, and the settings. */
let cachedSource: string | null | undefined;
let cachedRegion: EconomyRegionProfile | undefined;
let cachedSettings: Readonly<MarketSettings> | undefined;

/**
 * The world's market settings. Read again only when the stored text or the map's economy region changes: the read (JSON and
 * about 150 clamps) ran millions of times a month from the production loops and took about 70% of
 * a simulated month on map 2103 (docs/analytics/normal-weather-20261128.md §9). The result is frozen
 * because every caller shares it.
 */
export function getMarketSettings(): MarketSettings {
  let stored: string | null = null;
  try {
    stored = worldSettings.getItem(MARKET_SETTINGS_KEY);
  } catch {
    // Blocked storage: the code defaults apply.
  }
  const region = getEconomyRegionProfile();
  if (cachedSettings && stored === cachedSource && region === cachedRegion) return cachedSettings;
  cachedSettings = Object.freeze(readMarketSettings(stored));
  cachedSource = stored;
  cachedRegion = region;
  return cachedSettings;
}

function readMarketSettings(stored: string | null): MarketSettings {
  let parsed: Partial<MarketSettings> = {};
  try {
    if (stored) parsed = JSON.parse(stored) as Partial<MarketSettings>;
  } catch {
    // A damaged value: the code defaults apply.
  }
  return {
    foundingSpacingFactor: clamp("foundingSpacingFactor", parsed.foundingSpacingFactor),
    dissolveWealthShare: clamp("dissolveWealthShare", parsed.dissolveWealthShare),
    dissolveMonths: clamp("dissolveMonths", parsed.dissolveMonths),
    dissolveCargo: cargoMode(parsed.dissolveCargo),
    hayTrade: hayTradeMode(parsed.hayTrade),
    hayPayment: hayPaymentMode(parsed.hayPayment),
    craftSalePayment: craftSalePaymentMode(parsed.craftSalePayment),
    householdGoodsPayment: householdGoodsPaymentMode(parsed.householdGoodsPayment),
    freeGoodsTownPayment: freeGoodsTownPaymentMode(parsed.freeGoodsTownPayment),
    grainRepayment: grainRepaymentMode(parsed.grainRepayment),
    grainPurchaseCap: grainPurchaseCapMode(parsed.grainPurchaseCap),
    grainArbitrage: grainArbitrageMode(parsed.grainArbitrage),
    grainDearthEmbargo: grainDearthEmbargoMode(parsed.grainDearthEmbargo),
    grainVillageLimit: grainVillageLimitMode(parsed.grainVillageLimit),
    grainTradeFinance: grainTradeFinanceMode(parsed.grainTradeFinance),
    grainPriceDemand: grainPriceDemandMode(parsed.grainPriceDemand),
    grainUnpaidDemandMonths: clamp("grainUnpaidDemandMonths", parsed.grainUnpaidDemandMonths),
    grainMerchantUnpaidLimit: clamp("grainMerchantUnpaidLimit", parsed.grainMerchantUnpaidLimit),
    grainDebtRepayment: grainDebtRepaymentMode(parsed.grainDebtRepayment),
    grainTownRelief: grainTownReliefMode(parsed.grainTownRelief),
    grainChurchAlms: grainChurchAlmsMode(parsed.grainChurchAlms),
    churchAlmsShare: clamp("churchAlmsShare", parsed.churchAlmsShare),
    grainMerchantCreditBasis: grainMerchantCreditBasis(parsed.grainMerchantCreditBasis),
    grainReliefPriceMultiple: clamp("grainReliefPriceMultiple", parsed.grainReliefPriceMultiple),
    grainMerchantCreditMonths: clamp("grainMerchantCreditMonths", parsed.grainMerchantCreditMonths),
    grainTransitLossPerYear: clamp("grainTransitLossPerYear", parsed.grainTransitLossPerYear),
    landFreightPercentPerKm: clamp("landFreightPercentPerKm", parsed.landFreightPercentPerKm),
    seaFreightFactor: clamp("seaFreightFactor", parsed.seaFreightFactor),
    riverFreightFactor: clamp("riverFreightFactor", parsed.riverFreightFactor),
    ruralTownSpending: ruralTownSpendingMode(parsed.ruralTownSpending),
    ruralPurseMonths: clamp("ruralPurseMonths", parsed.ruralPurseMonths),
    ruralGoodsCreditMonths: clamp("ruralGoodsCreditMonths", parsed.ruralGoodsCreditMonths),
    townGoodsCreditMonths: clamp("townGoodsCreditMonths", parsed.townGoodsCreditMonths),
    ruralSpendElasticityAbove: clamp("ruralSpendElasticityAbove", parsed.ruralSpendElasticityAbove),
    ruralSpendElasticityBelow: clamp("ruralSpendElasticityBelow", parsed.ruralSpendElasticityBelow),
    ruralTownServices: clamp("ruralTownServices", parsed.ruralTownServices),
    ruralTownNeedStapleKg: clamp("ruralTownNeedStapleKg", parsed.ruralTownNeedStapleKg),
    ruralTownPaymentShare: clamp("ruralTownPaymentShare", parsed.ruralTownPaymentShare),
    ruralImputedRent: clamp("ruralImputedRent", parsed.ruralImputedRent),
    farmToolShortfallLabour: clamp("farmToolShortfallLabour", parsed.farmToolShortfallLabour),
    farmToolKgPerHectare: clamp("farmToolKgPerHectare", parsed.farmToolKgPerHectare),
    ironToolsKnownDemandShare: clamp("ironToolsKnownDemandShare", parsed.ironToolsKnownDemandShare),
    ironToolsDemonstratedDemandShare: clamp(
      "ironToolsDemonstratedDemandShare",
      parsed.ironToolsDemonstratedDemandShare
    ),
    townToolsKgPerPerson: clamp("townToolsKgPerPerson", parsed.townToolsKgPerPerson),
    townToolShortfallLabour: clamp("townToolShortfallLabour", parsed.townToolShortfallLabour),
    townToolShortfallTechnique: clamp("townToolShortfallTechnique", parsed.townToolShortfallTechnique),
    startToolsStockMonths: clamp("startToolsStockMonths", parsed.startToolsStockMonths),
    startToolsTreasuryShare: clamp("startToolsTreasuryShare", parsed.startToolsTreasuryShare),
    townLeadKgPerPerson: clamp("townLeadKgPerPerson", parsed.townLeadKgPerPerson),
    parishLeadKgPerPerson: clamp("parishLeadKgPerPerson", parsed.parishLeadKgPerPerson),
    townMasonryKgPerPerson: clamp("townMasonryKgPerPerson", parsed.townMasonryKgPerPerson),
    townPewterKgPerPerson: clamp("townPewterKgPerPerson", parsed.townPewterKgPerPerson),
    bronzeCastingsKgPerPerson: clamp("bronzeCastingsKgPerPerson", parsed.bronzeCastingsKgPerPerson),
    armsKgPerSoldier: clamp("armsKgPerSoldier", parsed.armsKgPerSoldier),
    militiaArmsKgPerPerson: clamp("militiaArmsKgPerPerson", parsed.militiaArmsKgPerPerson),
    armsLifetimeYears: clamp("armsLifetimeYears", parsed.armsLifetimeYears),
    armsBuildUpYears: clamp("armsBuildUpYears", parsed.armsBuildUpYears),
    harnessLifetimeYears: clamp("harnessLifetimeYears", parsed.harnessLifetimeYears),
    saltImports: saltImportMode(parsed.saltImports),
    saltReserveMonths: clamp("saltReserveMonths", parsed.saltReserveMonths),
    saltCreditMonths: clamp("saltCreditMonths", parsed.saltCreditMonths),
    saltworksRentShare: clamp("saltworksRentShare", parsed.saltworksRentShare),
    inlandHerbageSodium: clamp("inlandHerbageSodium", parsed.inlandHerbageSodium),
    coastalHerbageSodium: clamp("coastalHerbageSodium", parsed.coastalHerbageSodium),
    seaSprayDecayKm: clamp("seaSprayDecayKm", parsed.seaSprayDecayKm),
    aridHerbageSodium: clamp("aridHerbageSodium", parsed.aridHerbageSodium),
    saltLickShare: clamp("saltLickShare", parsed.saltLickShare),
    livestockSaltReserveMonths: clamp("livestockSaltReserveMonths", parsed.livestockSaltReserveMonths),
    saltMilkLoss: clamp("saltMilkLoss", parsed.saltMilkLoss),
    saltMaxCarcassLoss: clamp("saltMaxCarcassLoss", parsed.saltMaxCarcassLoss),
    saltBirthLoss: clamp("saltBirthLoss", parsed.saltBirthLoss),
    saltCullThreshold: clamp("saltCullThreshold", parsed.saltCullThreshold),
    saltDeathMonths: clamp("saltDeathMonths", parsed.saltDeathMonths),
    footwearDemand: footwearDemandMode(parsed.footwearDemand),
    footwearPairsPerPerson: clamp("footwearPairsPerPerson", parsed.footwearPairsPerPerson),
    leatherGoodsShare: clamp("leatherGoodsShare", parsed.leatherGoodsShare),
    summerHideLoss: clamp("summerHideLoss", parsed.summerHideLoss),
    byproductFarmgate: byproductFarmgateMode(parsed.byproductFarmgate),
    herdOfftakeSpread: herdOfftakeSpreadMode(parsed.herdOfftakeSpread),
    hayPlanHerd: hayPlanHerdMode(parsed.hayPlanHerd),
    urbanHarvestHelp: urbanHarvestHelpMode(parsed.urbanHarvestHelp),
    hayCatchUp: hayCatchUpMode(parsed.hayCatchUp),
    hayCatchUpMonths: clamp("hayCatchUpMonths", parsed.hayCatchUpMonths),
    ruralWorkYear: ruralWorkYearMode(parsed.ruralWorkYear),
    ruralWorkDaysPerYear: clamp("ruralWorkDaysPerYear", parsed.ruralWorkDaysPerYear),
    ruralChoreDaysPerAdult: clamp("ruralChoreDaysPerAdult", parsed.ruralChoreDaysPerAdult),
    ruralRestDays: ruralRestDaysMode(parsed.ruralRestDays),
    grainFeed: grainFeedMode(parsed.grainFeed),
    feedShortfallResponse: feedShortfallResponseMode(parsed.feedShortfallResponse),
    feedShortfallWorkShare: clamp("feedShortfallWorkShare", parsed.feedShortfallWorkShare),
    feedShortfallTiming: feedShortfallTimingMode(parsed.feedShortfallTiming),
    leanCondition: leanConditionMode(parsed.leanCondition),
    leanReserveMonths: clamp("leanReserveMonths", parsed.leanReserveMonths),
    leanMaxCarcassLoss: clamp("leanMaxCarcassLoss", parsed.leanMaxCarcassLoss),
    leanRefeedShare: clamp("leanRefeedShare", parsed.leanRefeedShare),
    leanCull: leanCullMode(parsed.leanCull),
    leanCullThreshold: clamp("leanCullThreshold", parsed.leanCullThreshold),
    leanDeaths: leanDeathMode(parsed.leanDeaths),
    feedCrisisBudget: feedCrisisBudgetMode(parsed.feedCrisisBudget),
    feedCrisisCashShare: clamp("feedCrisisCashShare", parsed.feedCrisisCashShare),
    leanMilkLoss: clamp("leanMilkLoss", parsed.leanMilkLoss),
    fodderValue: fodderValueMode(parsed.fodderValue),
    ruralRestDaysCustom: clamp("ruralRestDaysCustom", parsed.ruralRestDaysCustom),
    urbanHarvestHelpShare: clamp("urbanHarvestHelpShare", parsed.urbanHarvestHelpShare),
    smithIronLaborDaysPerKg: clamp("smithIronLaborDaysPerKg", parsed.smithIronLaborDaysPerKg),
    landedCostFloorMargin: clamp("landedCostFloorMargin", parsed.landedCostFloorMargin),
    tailorLaborDaysPerWardrobe: clamp("tailorLaborDaysPerWardrobe", parsed.tailorLaborDaysPerWardrobe),
    bootsLaborDaysPerPair: clamp("bootsLaborDaysPerPair", parsed.bootsLaborDaysPerPair),
    spinningLaborDaysPerKg: clamp("spinningLaborDaysPerKg", parsed.spinningLaborDaysPerKg),
    breadSellingLaborDaysPer100Kg: clamp("breadSellingLaborDaysPer100Kg", parsed.breadSellingLaborDaysPer100Kg),
    aleSellingLaborDaysPer1000L: clamp("aleSellingLaborDaysPer1000L", parsed.aleSellingLaborDaysPer1000L),
    barrelSellingLaborDaysPerBarrel: clamp("barrelSellingLaborDaysPerBarrel", parsed.barrelSellingLaborDaysPerBarrel),
    clothesMendingLaborDaysPerWardrobe: clamp(
      "clothesMendingLaborDaysPerWardrobe",
      parsed.clothesMendingLaborDaysPerWardrobe
    ),
    shoeMendingLaborDaysPerPair: clamp("shoeMendingLaborDaysPerPair", parsed.shoeMendingLaborDaysPerPair),
    laundryOutsourcedShare: clamp("laundryOutsourcedShare", parsed.laundryOutsourcedShare),
    laundryLaborDaysPerPiece: clamp("laundryLaborDaysPerPiece", parsed.laundryLaborDaysPerPiece),
    barberLaborDaysPerVisit: clamp("barberLaborDaysPerVisit", parsed.barberLaborDaysPerVisit),
    waterCarriedLitersPerPersonDay: clamp("waterCarriedLitersPerPersonDay", parsed.waterCarriedLitersPerPersonDay),
    waterCarryingLaborDaysPer1000L: clamp("waterCarryingLaborDaysPer1000L", parsed.waterCarryingLaborDaysPer1000L),
    portageLaborDaysPerTonne: clamp("portageLaborDaysPerTonne", parsed.portageLaborDaysPerTonne),
    byproductPricing: byproductPricingMode(parsed.byproductPricing),
    rawGoodDemand: rawGoodDemandMode(parsed.rawGoodDemand),
    beeswaxPricing: byproductPricingMode(parsed.beeswaxPricing, "beeswaxPricing"),
    waxSurplus: waxSurplusMode(parsed.waxSurplus),
    waxKeepMonths: clamp("waxKeepMonths", parsed.waxKeepMonths),
    waxTitheRate: clamp("waxTitheRate", parsed.waxTitheRate),
    ruralShoemakersPerThousand: clamp("ruralShoemakersPerThousand", parsed.ruralShoemakersPerThousand),
    householdGoodValues: householdGoodValueMode(parsed.householdGoodValues),
    curryingTallowKgPerHide: clamp("curryingTallowKgPerHide", parsed.curryingTallowKgPerHide),
    tallowLiveWeightShare: clamp("tallowLiveWeightShare", parsed.tallowLiveWeightShare),
    sheepSalveTallowKg: clamp("sheepSalveTallowKg", parsed.sheepSalveTallowKg),
    cartGreaseTallowKg: clamp("cartGreaseTallowKg", parsed.cartGreaseTallowKg),
    oxCartGreaseTallowKg: clamp("oxCartGreaseTallowKg", parsed.oxCartGreaseTallowKg),
    farmHarnessLeatherPerHead: clamp("farmHarnessLeatherPerHead", parsed.farmHarnessLeatherPerHead),
    shipbuildingTallowPerTar: clamp("shipbuildingTallowPerTar", parsed.shipbuildingTallowPerTar),
    fullingSoapBarrelsPerLot: clamp("fullingSoapBarrelsPerLot", parsed.fullingSoapBarrelsPerLot),
    bellowsLeatherPerLot: clamp("bellowsLeatherPerLot", parsed.bellowsLeatherPerLot),
    byproductPriceStockMonths: clamp("byproductPriceStockMonths", parsed.byproductPriceStockMonths),
    urbanHouseholdReserveMonths: clamp("urbanHouseholdReserveMonths", parsed.urbanHouseholdReserveMonths),
    byproductExport: byproductExportMode(parsed.byproductExport),
    beeswaxExport: byproductExportMode(parsed.beeswaxExport, "beeswaxExport"),
    woolExport: woolExportMode(parsed.woolExport),
    woolExportPriceShare: clamp("woolExportPriceShare", parsed.woolExportPriceShare),
    woolExportDomesticMonths: clamp("woolExportDomesticMonths", parsed.woolExportDomesticMonths),
    homeWoolKeepMonths: clamp("homeWoolKeepMonths", parsed.homeWoolKeepMonths),
    domesticTradeToll: clamp("domesticTradeToll", parsed.domesticTradeToll),
    tradeBuyerCreditMonths: clamp("tradeBuyerCreditMonths", parsed.tradeBuyerCreditMonths),
    craftSaleToll: clamp("craftSaleToll", parsed.craftSaleToll),
    marketTollOwner: marketTollOwnerMode(parsed.marketTollOwner),
    millMultureShare: clamp("millMultureShare", parsed.millMultureShare),
    millSacksPerMonth: clamp("millSacksPerMonth", parsed.millSacksPerMonth),
    millPlanSacksPerMonth: clamp("millPlanSacksPerMonth", parsed.millPlanSacksPerMonth),
    villageBrookMinFlux: clamp("villageBrookMinFlux", parsed.villageBrookMinFlux),
    millReplanTolerance: clamp("millReplanTolerance", parsed.millReplanTolerance),
    homeQuernShare: clamp("homeQuernShare", parsed.homeQuernShare),
    // Stored settings from before grain-milling-methods.md P2 kept the town's bread as `townFlourShare`.
    townBreadDietShare: clamp(
      "townBreadDietShare",
      parsed.townBreadDietShare ?? (parsed as { townFlourShare?: unknown }).townFlourShare
    ),
    handQuernKgPerHour: clamp("handQuernKgPerHour", parsed.handQuernKgPerHour),
    handQuernSuppression: handQuernSuppressionMode(parsed.handQuernSuppression),
    handQuernSuppressedShare: clamp("handQuernSuppressedShare", parsed.handQuernSuppressedShare),
    millMinTownPeople: clamp("millMinTownPeople", parsed.millMinTownPeople),
    flourStockDemandMonths: clamp("flourStockDemandMonths", parsed.flourStockDemandMonths),
    windmillMinMeanUtilization: clamp("windmillMinMeanUtilization", parsed.windmillMinMeanUtilization),
    lordPurseMonthlySpend: clamp("lordPurseMonthlySpend", parsed.lordPurseMonthlySpend),
    lordsRentIncomeShare: clamp("lordsRentIncomeShare", parsed.lordsRentIncomeShare),
    harvestTithe: harvestTitheMode(parsed.harvestTithe),
    harvestTithePayment: harvestTithePaymentMode(parsed.harvestTithePayment),
    landTaxHarvestShare: clamp("landTaxHarvestShare", parsed.landTaxHarvestShare),
    woolClothMaxTradeDays: clamp("woolClothMaxTradeDays", parsed.woolClothMaxTradeDays),
    metalMaxTradeDays: clamp("metalMaxTradeDays", parsed.metalMaxTradeDays),
    charcoalMaxTradeDays: clamp("charcoalMaxTradeDays", parsed.charcoalMaxTradeDays),
    extractionHiringPriceMonths: clamp("extractionHiringPriceMonths", parsed.extractionHiringPriceMonths),
    extractionCrewReviewMonths: clamp("extractionCrewReviewMonths", parsed.extractionCrewReviewMonths),
    smelterHiringBasis: hiringBasisMode(parsed.smelterHiringBasis, getDefaultMarketSettings().smelterHiringBasis),
    smelterHiringStockMonths: clamp("smelterHiringStockMonths", parsed.smelterHiringStockMonths),
    smelterHiringFloorStockMonths: clamp("smelterHiringFloorStockMonths", parsed.smelterHiringFloorStockMonths),
    mineHiringBasis: mineHiringBasisMode(parsed.mineHiringBasis),
    mineHiringStockMonths: clamp("mineHiringStockMonths", parsed.mineHiringStockMonths),
    mineHiringFloorStockMonths: clamp("mineHiringFloorStockMonths", parsed.mineHiringFloorStockMonths),
    localHouseMaxTradeDays: clamp("localHouseMaxTradeDays", parsed.localHouseMaxTradeDays),
    regionalHouseMaxTradeDays: clamp("regionalHouseMaxTradeDays", parsed.regionalHouseMaxTradeDays),
    majorHouseMaxTradeDays: clamp("majorHouseMaxTradeDays", parsed.majorHouseMaxTradeDays),
    merchantProductionOrders: merchantProductionOrderMode(parsed.merchantProductionOrders),
    forestTarKilns: forestTarKilnMode(parsed.forestTarKilns),
    tarKilnBarrelsPerHousehold: clamp("tarKilnBarrelsPerHousehold", parsed.tarKilnBarrelsPerHousehold),
    tarKilnReserveMonths: clamp("tarKilnReserveMonths", parsed.tarKilnReserveMonths),
    mineRoyaltyOwner: mineRoyaltyOwnerMode(parsed.mineRoyaltyOwner),
    merchantOrderShare: clamp("merchantOrderShare", parsed.merchantOrderShare),
    merchantOrderLaborShare: clamp("merchantOrderLaborShare", parsed.merchantOrderLaborShare),
    merchantOrderMinMargin: clamp("merchantOrderMinMargin", parsed.merchantOrderMinMargin),
    warSubsidyUrbanShare: clamp("warSubsidyUrbanShare", parsed.warSubsidyUrbanShare),
    warSubsidyRuralShare: clamp("warSubsidyRuralShare", parsed.warSubsidyRuralShare),
    townWorkshopProfitShare: clamp("townWorkshopProfitShare", parsed.townWorkshopProfitShare),
    byproductExportReserveMonths: clamp("byproductExportReserveMonths", parsed.byproductExportReserveMonths),
    byproductExportShare: clamp("byproductExportShare", parsed.byproductExportShare),
    byproductReturnMonths: clamp("byproductReturnMonths", parsed.byproductReturnMonths),
    byproductKeepMonths: clamp("byproductKeepMonths", parsed.byproductKeepMonths),
    byproductExcessSpoil: clamp("byproductExcessSpoil", parsed.byproductExcessSpoil),
    fuelChoice: fuelChoiceMode(parsed.fuelChoice),
    fuelPriceElasticity: clamp("fuelPriceElasticity", parsed.fuelPriceElasticity),
    peatCutPlan: peatCutPlanMode(parsed.peatCutPlan),
    guildSurplusUse: guildSurplusUseMode(parsed.guildSurplusUse),
    townSurplusSweep: townSurplusSweepMode(parsed.townSurplusSweep),
    cellCheeseSale: cellCheeseSaleMode(parsed.cellCheeseSale),
    ruralDairyUse: ruralDairyUseMode(parsed.ruralDairyUse),
    dairyDemand: dairyDemandMode(parsed.dairyDemand),
    cheeseReferencePrice: cheeseReferencePriceMode(parsed.cheeseReferencePrice),
    beddingCashReserve: beddingCashReserveMode(parsed.beddingCashReserve),
    stateReserveFloor: stateReserveFloorMode(parsed.stateReserveFloor),
    stateReserveYears: clamp("stateReserveYears", parsed.stateReserveYears),
    stapleCarryoverMonths: clamp("stapleCarryoverMonths", parsed.stapleCarryoverMonths),
    townGrainDietShare: clamp("townGrainDietShare", parsed.townGrainDietShare),
    stapleSeasonalRisePerMonth: clamp("stapleSeasonalRisePerMonth", parsed.stapleSeasonalRisePerMonth),
    ruralGoodsStockMonths: clamp("ruralGoodsStockMonths", parsed.ruralGoodsStockMonths),
    gardenFibreSquareMetresPerPerson: clamp(
      "gardenFibreSquareMetresPerPerson",
      parsed.gardenFibreSquareMetresPerPerson
    ),
    gardenFibreKgPerSquareMetre: clamp("gardenFibreKgPerSquareMetre", parsed.gardenFibreKgPerSquareMetre),
    woolWardrobesPerAdultYear: clamp("woolWardrobesPerAdultYear", parsed.woolWardrobesPerAdultYear),
    linenWardrobesPerAdultYear: clamp("linenWardrobesPerAdultYear", parsed.linenWardrobesPerAdultYear),
    childWardrobeFactor: clamp("childWardrobeFactor", parsed.childWardrobeFactor),
    poorWardrobeFactor: clamp("poorWardrobeFactor", parsed.poorWardrobeFactor),
    undyedWoolWardrobeShare: clamp("undyedWoolWardrobeShare", parsed.undyedWoolWardrobeShare),
    sheepPerRuralPerson: clamp("sheepPerRuralPerson", parsed.sheepPerRuralPerson),
    sheepTargetRange: sheepTargetRangeMode(parsed.sheepTargetRange),
    woolHerdBalance: woolHerdBalanceMode(parsed.woolHerdBalance),
    woolHerdAdjustPerYear: clamp("woolHerdAdjustPerYear", parsed.woolHerdAdjustPerYear),
    closedWoolHerdMargin: clamp("closedWoolHerdMargin", parsed.closedWoolHerdMargin),
    closedWoolHerdFactorMin: clamp("closedWoolHerdFactorMin", parsed.closedWoolHerdFactorMin),
    woadHectaresPerThousandPeople: clamp("woadHectaresPerThousandPeople", parsed.woadHectaresPerThousandPeople),
    livestockEraScaling: livestockEraScalingMode(parsed.livestockEraScaling),
    livestockEraFloor: livestockEraFloorMode(parsed.livestockEraFloor),
    grazingDryMatterIntakeShare: clamp("grazingDryMatterIntakeShare", parsed.grazingDryMatterIntakeShare),
    sheepLiveWeightKg: clamp("sheepLiveWeightKg", parsed.sheepLiveWeightKg),
    goatLiveWeightKg: clamp("goatLiveWeightKg", parsed.goatLiveWeightKg),
    cattleLiveWeightKg: clamp("cattleLiveWeightKg", parsed.cattleLiveWeightKg),
    horseLiveWeightKg: clamp("horseLiveWeightKg", parsed.horseLiveWeightKg),
    horsePastureFeedShare: clamp("horsePastureFeedShare", parsed.horsePastureFeedShare),
    camelLiveWeightKg: clamp("camelLiveWeightKg", parsed.camelLiveWeightKg),
    staplePriceCeiling: clamp("staplePriceCeiling", parsed.staplePriceCeiling),
    staplePriceFloor: clamp("staplePriceFloor", parsed.staplePriceFloor),
    stapleSurplusElasticity: clamp("stapleSurplusElasticity", parsed.stapleSurplusElasticity),
    harvestVariability: clamp("harvestVariability", parsed.harvestVariability),
    dairyTraditionSource: dairyTraditionSourceMode(parsed.dairyTraditionSource),
    guildSpendRate: clamp("guildSpendRate", parsed.guildSpendRate),
    guildReserveMonths: clamp("guildReserveMonths", parsed.guildReserveMonths),
    candleDemand: candleDemandMode(parsed.candleDemand),
    ruralTallowCandles: ruralTallowCandlesMode(parsed.ruralTallowCandles),
    candleKgPerPerson: clamp("candleKgPerPerson", parsed.candleKgPerPerson),
    waxCandleKgPerPerson: clamp("waxCandleKgPerPerson", parsed.waxCandleKgPerPerson),
    ruralChandlersPerThousand: clamp("ruralChandlersPerThousand", parsed.ruralChandlersPerThousand),
    wageSubsistenceMultiple: clamp("wageSubsistenceMultiple", parsed.wageSubsistenceMultiple),
    cheeseMakingDaysPerMilkLot: clamp("cheeseMakingDaysPerMilkLot", parsed.cheeseMakingDaysPerMilkLot),
    ruralCheeseEatShare: clamp("ruralCheeseEatShare", parsed.ruralCheeseEatShare),
    dairyTraditionHalfLifeYears: clamp("dairyTraditionHalfLifeYears", parsed.dairyTraditionHalfLifeYears),
    animalProteinCapGramsPerDay: clamp("animalProteinCapGramsPerDay", parsed.animalProteinCapGramsPerDay),
    cheeseStorageLossPerMonth: clamp("cheeseStorageLossPerMonth", parsed.cheeseStorageLossPerMonth),
    cheesePriceElasticity: clamp("cheesePriceElasticity", parsed.cheesePriceElasticity),
    surplusRuralWeight: clamp("surplusRuralWeight", parsed.surplusRuralWeight),
    surplusReserveFactor: clamp("surplusReserveFactor", parsed.surplusReserveFactor),
    harvestReserveMonths: clamp("harvestReserveMonths", parsed.harvestReserveMonths),
    merchantProfitShare: clamp("merchantProfitShare", parsed.merchantProfitShare),
    merchantProfitUse: profitUse(parsed.merchantProfitUse),
    merchantReserveYears: clamp("merchantReserveYears", parsed.merchantReserveYears),
    characterReserve: characterReserveMode(parsed.characterReserve),
    rulerReserveYears: clamp("rulerReserveYears", parsed.rulerReserveYears),
    officeReserveYears: clamp("officeReserveYears", parsed.officeReserveYears),
    commanderReserveYears: clamp("commanderReserveYears", parsed.commanderReserveYears),
    commonReserveYears: clamp("commonReserveYears", parsed.commonReserveYears),
    heirlessEstate: heirlessEstateMode(parsed.heirlessEstate),
    estateClaimMonths: clamp("estateClaimMonths", parsed.estateClaimMonths),
    stateBudgetIncome: stateBudgetIncomeMode(parsed.stateBudgetIncome),
    guildMasterSeat: guildMasterSeatMode(parsed.guildMasterSeat),
    guildMasterIncome: guildMasterIncomeMode(parsed.guildMasterIncome),
    guildMasterWorkshopShare: clamp("guildMasterWorkshopShare", parsed.guildMasterWorkshopShare),
    guildMasterRetireRatio: clamp("guildMasterRetireRatio", parsed.guildMasterRetireRatio)
  };
}

export function setMarketSettings(patch: Partial<MarketSettings>): MarketSettings {
  const next = { ...getMarketSettings(), ...patch };
  const settings: MarketSettings = {
    foundingSpacingFactor: clamp("foundingSpacingFactor", next.foundingSpacingFactor),
    dissolveWealthShare: clamp("dissolveWealthShare", next.dissolveWealthShare),
    dissolveMonths: clamp("dissolveMonths", next.dissolveMonths),
    dissolveCargo: cargoMode(next.dissolveCargo),
    hayTrade: hayTradeMode(next.hayTrade),
    hayPayment: hayPaymentMode(next.hayPayment),
    craftSalePayment: craftSalePaymentMode(next.craftSalePayment),
    householdGoodsPayment: householdGoodsPaymentMode(next.householdGoodsPayment),
    freeGoodsTownPayment: freeGoodsTownPaymentMode(next.freeGoodsTownPayment),
    grainRepayment: grainRepaymentMode(next.grainRepayment),
    grainPurchaseCap: grainPurchaseCapMode(next.grainPurchaseCap),
    grainArbitrage: grainArbitrageMode(next.grainArbitrage),
    grainDearthEmbargo: grainDearthEmbargoMode(next.grainDearthEmbargo),
    grainVillageLimit: grainVillageLimitMode(next.grainVillageLimit),
    grainTradeFinance: grainTradeFinanceMode(next.grainTradeFinance),
    grainPriceDemand: grainPriceDemandMode(next.grainPriceDemand),
    grainUnpaidDemandMonths: clamp("grainUnpaidDemandMonths", next.grainUnpaidDemandMonths),
    grainMerchantUnpaidLimit: clamp("grainMerchantUnpaidLimit", next.grainMerchantUnpaidLimit),
    grainDebtRepayment: grainDebtRepaymentMode(next.grainDebtRepayment),
    grainTownRelief: grainTownReliefMode(next.grainTownRelief),
    grainChurchAlms: grainChurchAlmsMode(next.grainChurchAlms),
    churchAlmsShare: clamp("churchAlmsShare", next.churchAlmsShare),
    grainMerchantCreditBasis: grainMerchantCreditBasis(next.grainMerchantCreditBasis),
    grainReliefPriceMultiple: clamp("grainReliefPriceMultiple", next.grainReliefPriceMultiple),
    grainMerchantCreditMonths: clamp("grainMerchantCreditMonths", next.grainMerchantCreditMonths),
    grainTransitLossPerYear: clamp("grainTransitLossPerYear", next.grainTransitLossPerYear),
    landFreightPercentPerKm: clamp("landFreightPercentPerKm", next.landFreightPercentPerKm),
    seaFreightFactor: clamp("seaFreightFactor", next.seaFreightFactor),
    riverFreightFactor: clamp("riverFreightFactor", next.riverFreightFactor),
    ruralTownSpending: ruralTownSpendingMode(next.ruralTownSpending),
    ruralPurseMonths: clamp("ruralPurseMonths", next.ruralPurseMonths),
    ruralGoodsCreditMonths: clamp("ruralGoodsCreditMonths", next.ruralGoodsCreditMonths),
    townGoodsCreditMonths: clamp("townGoodsCreditMonths", next.townGoodsCreditMonths),
    ruralSpendElasticityAbove: clamp("ruralSpendElasticityAbove", next.ruralSpendElasticityAbove),
    ruralSpendElasticityBelow: clamp("ruralSpendElasticityBelow", next.ruralSpendElasticityBelow),
    ruralTownServices: clamp("ruralTownServices", next.ruralTownServices),
    ruralTownNeedStapleKg: clamp("ruralTownNeedStapleKg", next.ruralTownNeedStapleKg),
    ruralTownPaymentShare: clamp("ruralTownPaymentShare", next.ruralTownPaymentShare),
    ruralImputedRent: clamp("ruralImputedRent", next.ruralImputedRent),
    farmToolShortfallLabour: clamp("farmToolShortfallLabour", next.farmToolShortfallLabour),
    farmToolKgPerHectare: clamp("farmToolKgPerHectare", next.farmToolKgPerHectare),
    ironToolsKnownDemandShare: clamp("ironToolsKnownDemandShare", next.ironToolsKnownDemandShare),
    ironToolsDemonstratedDemandShare: clamp("ironToolsDemonstratedDemandShare", next.ironToolsDemonstratedDemandShare),
    townToolsKgPerPerson: clamp("townToolsKgPerPerson", next.townToolsKgPerPerson),
    townToolShortfallLabour: clamp("townToolShortfallLabour", next.townToolShortfallLabour),
    townToolShortfallTechnique: clamp("townToolShortfallTechnique", next.townToolShortfallTechnique),
    startToolsStockMonths: clamp("startToolsStockMonths", next.startToolsStockMonths),
    startToolsTreasuryShare: clamp("startToolsTreasuryShare", next.startToolsTreasuryShare),
    townLeadKgPerPerson: clamp("townLeadKgPerPerson", next.townLeadKgPerPerson),
    parishLeadKgPerPerson: clamp("parishLeadKgPerPerson", next.parishLeadKgPerPerson),
    townMasonryKgPerPerson: clamp("townMasonryKgPerPerson", next.townMasonryKgPerPerson),
    townPewterKgPerPerson: clamp("townPewterKgPerPerson", next.townPewterKgPerPerson),
    bronzeCastingsKgPerPerson: clamp("bronzeCastingsKgPerPerson", next.bronzeCastingsKgPerPerson),
    armsKgPerSoldier: clamp("armsKgPerSoldier", next.armsKgPerSoldier),
    militiaArmsKgPerPerson: clamp("militiaArmsKgPerPerson", next.militiaArmsKgPerPerson),
    armsLifetimeYears: clamp("armsLifetimeYears", next.armsLifetimeYears),
    armsBuildUpYears: clamp("armsBuildUpYears", next.armsBuildUpYears),
    harnessLifetimeYears: clamp("harnessLifetimeYears", next.harnessLifetimeYears),
    saltImports: saltImportMode(next.saltImports),
    saltReserveMonths: clamp("saltReserveMonths", next.saltReserveMonths),
    saltCreditMonths: clamp("saltCreditMonths", next.saltCreditMonths),
    saltworksRentShare: clamp("saltworksRentShare", next.saltworksRentShare),
    inlandHerbageSodium: clamp("inlandHerbageSodium", next.inlandHerbageSodium),
    coastalHerbageSodium: clamp("coastalHerbageSodium", next.coastalHerbageSodium),
    seaSprayDecayKm: clamp("seaSprayDecayKm", next.seaSprayDecayKm),
    aridHerbageSodium: clamp("aridHerbageSodium", next.aridHerbageSodium),
    saltLickShare: clamp("saltLickShare", next.saltLickShare),
    livestockSaltReserveMonths: clamp("livestockSaltReserveMonths", next.livestockSaltReserveMonths),
    saltMilkLoss: clamp("saltMilkLoss", next.saltMilkLoss),
    saltMaxCarcassLoss: clamp("saltMaxCarcassLoss", next.saltMaxCarcassLoss),
    saltBirthLoss: clamp("saltBirthLoss", next.saltBirthLoss),
    saltCullThreshold: clamp("saltCullThreshold", next.saltCullThreshold),
    saltDeathMonths: clamp("saltDeathMonths", next.saltDeathMonths),
    footwearDemand: footwearDemandMode(next.footwearDemand),
    footwearPairsPerPerson: clamp("footwearPairsPerPerson", next.footwearPairsPerPerson),
    leatherGoodsShare: clamp("leatherGoodsShare", next.leatherGoodsShare),
    summerHideLoss: clamp("summerHideLoss", next.summerHideLoss),
    byproductFarmgate: byproductFarmgateMode(next.byproductFarmgate),
    herdOfftakeSpread: herdOfftakeSpreadMode(next.herdOfftakeSpread),
    hayPlanHerd: hayPlanHerdMode(next.hayPlanHerd),
    urbanHarvestHelp: urbanHarvestHelpMode(next.urbanHarvestHelp),
    hayCatchUp: hayCatchUpMode(next.hayCatchUp),
    hayCatchUpMonths: clamp("hayCatchUpMonths", next.hayCatchUpMonths),
    ruralWorkYear: ruralWorkYearMode(next.ruralWorkYear),
    ruralWorkDaysPerYear: clamp("ruralWorkDaysPerYear", next.ruralWorkDaysPerYear),
    ruralChoreDaysPerAdult: clamp("ruralChoreDaysPerAdult", next.ruralChoreDaysPerAdult),
    ruralRestDays: ruralRestDaysMode(next.ruralRestDays),
    grainFeed: grainFeedMode(next.grainFeed),
    feedShortfallResponse: feedShortfallResponseMode(next.feedShortfallResponse),
    feedShortfallWorkShare: clamp("feedShortfallWorkShare", next.feedShortfallWorkShare),
    feedShortfallTiming: feedShortfallTimingMode(next.feedShortfallTiming),
    leanCondition: leanConditionMode(next.leanCondition),
    leanReserveMonths: clamp("leanReserveMonths", next.leanReserveMonths),
    leanMaxCarcassLoss: clamp("leanMaxCarcassLoss", next.leanMaxCarcassLoss),
    leanRefeedShare: clamp("leanRefeedShare", next.leanRefeedShare),
    leanCull: leanCullMode(next.leanCull),
    leanCullThreshold: clamp("leanCullThreshold", next.leanCullThreshold),
    leanDeaths: leanDeathMode(next.leanDeaths),
    feedCrisisBudget: feedCrisisBudgetMode(next.feedCrisisBudget),
    feedCrisisCashShare: clamp("feedCrisisCashShare", next.feedCrisisCashShare),
    leanMilkLoss: clamp("leanMilkLoss", next.leanMilkLoss),
    fodderValue: fodderValueMode(next.fodderValue),
    ruralRestDaysCustom: clamp("ruralRestDaysCustom", next.ruralRestDaysCustom),
    urbanHarvestHelpShare: clamp("urbanHarvestHelpShare", next.urbanHarvestHelpShare),
    smithIronLaborDaysPerKg: clamp("smithIronLaborDaysPerKg", next.smithIronLaborDaysPerKg),
    landedCostFloorMargin: clamp("landedCostFloorMargin", next.landedCostFloorMargin),
    tailorLaborDaysPerWardrobe: clamp("tailorLaborDaysPerWardrobe", next.tailorLaborDaysPerWardrobe),
    bootsLaborDaysPerPair: clamp("bootsLaborDaysPerPair", next.bootsLaborDaysPerPair),
    spinningLaborDaysPerKg: clamp("spinningLaborDaysPerKg", next.spinningLaborDaysPerKg),
    breadSellingLaborDaysPer100Kg: clamp("breadSellingLaborDaysPer100Kg", next.breadSellingLaborDaysPer100Kg),
    aleSellingLaborDaysPer1000L: clamp("aleSellingLaborDaysPer1000L", next.aleSellingLaborDaysPer1000L),
    barrelSellingLaborDaysPerBarrel: clamp("barrelSellingLaborDaysPerBarrel", next.barrelSellingLaborDaysPerBarrel),
    clothesMendingLaborDaysPerWardrobe: clamp(
      "clothesMendingLaborDaysPerWardrobe",
      next.clothesMendingLaborDaysPerWardrobe
    ),
    shoeMendingLaborDaysPerPair: clamp("shoeMendingLaborDaysPerPair", next.shoeMendingLaborDaysPerPair),
    laundryOutsourcedShare: clamp("laundryOutsourcedShare", next.laundryOutsourcedShare),
    laundryLaborDaysPerPiece: clamp("laundryLaborDaysPerPiece", next.laundryLaborDaysPerPiece),
    barberLaborDaysPerVisit: clamp("barberLaborDaysPerVisit", next.barberLaborDaysPerVisit),
    waterCarriedLitersPerPersonDay: clamp("waterCarriedLitersPerPersonDay", next.waterCarriedLitersPerPersonDay),
    waterCarryingLaborDaysPer1000L: clamp("waterCarryingLaborDaysPer1000L", next.waterCarryingLaborDaysPer1000L),
    portageLaborDaysPerTonne: clamp("portageLaborDaysPerTonne", next.portageLaborDaysPerTonne),
    byproductPricing: byproductPricingMode(next.byproductPricing),
    rawGoodDemand: rawGoodDemandMode(next.rawGoodDemand),
    beeswaxPricing: byproductPricingMode(next.beeswaxPricing, "beeswaxPricing"),
    waxSurplus: waxSurplusMode(next.waxSurplus),
    waxKeepMonths: clamp("waxKeepMonths", next.waxKeepMonths),
    waxTitheRate: clamp("waxTitheRate", next.waxTitheRate),
    ruralShoemakersPerThousand: clamp("ruralShoemakersPerThousand", next.ruralShoemakersPerThousand),
    householdGoodValues: householdGoodValueMode(next.householdGoodValues),
    curryingTallowKgPerHide: clamp("curryingTallowKgPerHide", next.curryingTallowKgPerHide),
    tallowLiveWeightShare: clamp("tallowLiveWeightShare", next.tallowLiveWeightShare),
    sheepSalveTallowKg: clamp("sheepSalveTallowKg", next.sheepSalveTallowKg),
    cartGreaseTallowKg: clamp("cartGreaseTallowKg", next.cartGreaseTallowKg),
    oxCartGreaseTallowKg: clamp("oxCartGreaseTallowKg", next.oxCartGreaseTallowKg),
    farmHarnessLeatherPerHead: clamp("farmHarnessLeatherPerHead", next.farmHarnessLeatherPerHead),
    shipbuildingTallowPerTar: clamp("shipbuildingTallowPerTar", next.shipbuildingTallowPerTar),
    fullingSoapBarrelsPerLot: clamp("fullingSoapBarrelsPerLot", next.fullingSoapBarrelsPerLot),
    bellowsLeatherPerLot: clamp("bellowsLeatherPerLot", next.bellowsLeatherPerLot),
    byproductPriceStockMonths: clamp("byproductPriceStockMonths", next.byproductPriceStockMonths),
    urbanHouseholdReserveMonths: clamp("urbanHouseholdReserveMonths", next.urbanHouseholdReserveMonths),
    byproductExport: byproductExportMode(next.byproductExport),
    beeswaxExport: byproductExportMode(next.beeswaxExport, "beeswaxExport"),
    woolExport: woolExportMode(next.woolExport),
    woolExportPriceShare: clamp("woolExportPriceShare", next.woolExportPriceShare),
    woolExportDomesticMonths: clamp("woolExportDomesticMonths", next.woolExportDomesticMonths),
    homeWoolKeepMonths: clamp("homeWoolKeepMonths", next.homeWoolKeepMonths),
    domesticTradeToll: clamp("domesticTradeToll", next.domesticTradeToll),
    tradeBuyerCreditMonths: clamp("tradeBuyerCreditMonths", next.tradeBuyerCreditMonths),
    craftSaleToll: clamp("craftSaleToll", next.craftSaleToll),
    marketTollOwner: marketTollOwnerMode(next.marketTollOwner),
    millMultureShare: clamp("millMultureShare", next.millMultureShare),
    millSacksPerMonth: clamp("millSacksPerMonth", next.millSacksPerMonth),
    millPlanSacksPerMonth: clamp("millPlanSacksPerMonth", next.millPlanSacksPerMonth),
    villageBrookMinFlux: clamp("villageBrookMinFlux", next.villageBrookMinFlux),
    millReplanTolerance: clamp("millReplanTolerance", next.millReplanTolerance),
    homeQuernShare: clamp("homeQuernShare", next.homeQuernShare),
    townBreadDietShare: clamp("townBreadDietShare", next.townBreadDietShare),
    handQuernKgPerHour: clamp("handQuernKgPerHour", next.handQuernKgPerHour),
    handQuernSuppression: handQuernSuppressionMode(next.handQuernSuppression),
    handQuernSuppressedShare: clamp("handQuernSuppressedShare", next.handQuernSuppressedShare),
    millMinTownPeople: clamp("millMinTownPeople", next.millMinTownPeople),
    flourStockDemandMonths: clamp("flourStockDemandMonths", next.flourStockDemandMonths),
    windmillMinMeanUtilization: clamp("windmillMinMeanUtilization", next.windmillMinMeanUtilization),
    lordPurseMonthlySpend: clamp("lordPurseMonthlySpend", next.lordPurseMonthlySpend),
    lordsRentIncomeShare: clamp("lordsRentIncomeShare", next.lordsRentIncomeShare),
    harvestTithe: harvestTitheMode(next.harvestTithe),
    harvestTithePayment: harvestTithePaymentMode(next.harvestTithePayment),
    landTaxHarvestShare: clamp("landTaxHarvestShare", next.landTaxHarvestShare),
    woolClothMaxTradeDays: clamp("woolClothMaxTradeDays", next.woolClothMaxTradeDays),
    metalMaxTradeDays: clamp("metalMaxTradeDays", next.metalMaxTradeDays),
    charcoalMaxTradeDays: clamp("charcoalMaxTradeDays", next.charcoalMaxTradeDays),
    extractionHiringPriceMonths: clamp("extractionHiringPriceMonths", next.extractionHiringPriceMonths),
    extractionCrewReviewMonths: clamp("extractionCrewReviewMonths", next.extractionCrewReviewMonths),
    smelterHiringBasis: hiringBasisMode(next.smelterHiringBasis, getDefaultMarketSettings().smelterHiringBasis),
    smelterHiringStockMonths: clamp("smelterHiringStockMonths", next.smelterHiringStockMonths),
    smelterHiringFloorStockMonths: clamp("smelterHiringFloorStockMonths", next.smelterHiringFloorStockMonths),
    mineHiringBasis: mineHiringBasisMode(next.mineHiringBasis),
    mineHiringStockMonths: clamp("mineHiringStockMonths", next.mineHiringStockMonths),
    mineHiringFloorStockMonths: clamp("mineHiringFloorStockMonths", next.mineHiringFloorStockMonths),
    localHouseMaxTradeDays: clamp("localHouseMaxTradeDays", next.localHouseMaxTradeDays),
    regionalHouseMaxTradeDays: clamp("regionalHouseMaxTradeDays", next.regionalHouseMaxTradeDays),
    majorHouseMaxTradeDays: clamp("majorHouseMaxTradeDays", next.majorHouseMaxTradeDays),
    merchantProductionOrders: merchantProductionOrderMode(next.merchantProductionOrders),
    forestTarKilns: forestTarKilnMode(next.forestTarKilns),
    tarKilnBarrelsPerHousehold: clamp("tarKilnBarrelsPerHousehold", next.tarKilnBarrelsPerHousehold),
    tarKilnReserveMonths: clamp("tarKilnReserveMonths", next.tarKilnReserveMonths),
    mineRoyaltyOwner: mineRoyaltyOwnerMode(next.mineRoyaltyOwner),
    merchantOrderShare: clamp("merchantOrderShare", next.merchantOrderShare),
    merchantOrderLaborShare: clamp("merchantOrderLaborShare", next.merchantOrderLaborShare),
    merchantOrderMinMargin: clamp("merchantOrderMinMargin", next.merchantOrderMinMargin),
    warSubsidyUrbanShare: clamp("warSubsidyUrbanShare", next.warSubsidyUrbanShare),
    warSubsidyRuralShare: clamp("warSubsidyRuralShare", next.warSubsidyRuralShare),
    townWorkshopProfitShare: clamp("townWorkshopProfitShare", next.townWorkshopProfitShare),
    byproductExportReserveMonths: clamp("byproductExportReserveMonths", next.byproductExportReserveMonths),
    byproductExportShare: clamp("byproductExportShare", next.byproductExportShare),
    byproductReturnMonths: clamp("byproductReturnMonths", next.byproductReturnMonths),
    byproductKeepMonths: clamp("byproductKeepMonths", next.byproductKeepMonths),
    byproductExcessSpoil: clamp("byproductExcessSpoil", next.byproductExcessSpoil),
    fuelChoice: fuelChoiceMode(next.fuelChoice),
    fuelPriceElasticity: clamp("fuelPriceElasticity", next.fuelPriceElasticity),
    peatCutPlan: peatCutPlanMode(next.peatCutPlan),
    guildSurplusUse: guildSurplusUseMode(next.guildSurplusUse),
    townSurplusSweep: townSurplusSweepMode(next.townSurplusSweep),
    cellCheeseSale: cellCheeseSaleMode(next.cellCheeseSale),
    ruralDairyUse: ruralDairyUseMode(next.ruralDairyUse),
    dairyDemand: dairyDemandMode(next.dairyDemand),
    cheeseReferencePrice: cheeseReferencePriceMode(next.cheeseReferencePrice),
    beddingCashReserve: beddingCashReserveMode(next.beddingCashReserve),
    stateReserveFloor: stateReserveFloorMode(next.stateReserveFloor),
    stateReserveYears: clamp("stateReserveYears", next.stateReserveYears),
    stapleCarryoverMonths: clamp("stapleCarryoverMonths", next.stapleCarryoverMonths),
    townGrainDietShare: clamp("townGrainDietShare", next.townGrainDietShare),
    stapleSeasonalRisePerMonth: clamp("stapleSeasonalRisePerMonth", next.stapleSeasonalRisePerMonth),
    ruralGoodsStockMonths: clamp("ruralGoodsStockMonths", next.ruralGoodsStockMonths),
    gardenFibreSquareMetresPerPerson: clamp("gardenFibreSquareMetresPerPerson", next.gardenFibreSquareMetresPerPerson),
    gardenFibreKgPerSquareMetre: clamp("gardenFibreKgPerSquareMetre", next.gardenFibreKgPerSquareMetre),
    woolWardrobesPerAdultYear: clamp("woolWardrobesPerAdultYear", next.woolWardrobesPerAdultYear),
    linenWardrobesPerAdultYear: clamp("linenWardrobesPerAdultYear", next.linenWardrobesPerAdultYear),
    childWardrobeFactor: clamp("childWardrobeFactor", next.childWardrobeFactor),
    poorWardrobeFactor: clamp("poorWardrobeFactor", next.poorWardrobeFactor),
    undyedWoolWardrobeShare: clamp("undyedWoolWardrobeShare", next.undyedWoolWardrobeShare),
    sheepPerRuralPerson: clamp("sheepPerRuralPerson", next.sheepPerRuralPerson),
    sheepTargetRange: sheepTargetRangeMode(next.sheepTargetRange),
    woolHerdBalance: woolHerdBalanceMode(next.woolHerdBalance),
    woolHerdAdjustPerYear: clamp("woolHerdAdjustPerYear", next.woolHerdAdjustPerYear),
    closedWoolHerdMargin: clamp("closedWoolHerdMargin", next.closedWoolHerdMargin),
    closedWoolHerdFactorMin: clamp("closedWoolHerdFactorMin", next.closedWoolHerdFactorMin),
    woadHectaresPerThousandPeople: clamp("woadHectaresPerThousandPeople", next.woadHectaresPerThousandPeople),
    livestockEraScaling: livestockEraScalingMode(next.livestockEraScaling),
    livestockEraFloor: livestockEraFloorMode(next.livestockEraFloor),
    grazingDryMatterIntakeShare: clamp("grazingDryMatterIntakeShare", next.grazingDryMatterIntakeShare),
    sheepLiveWeightKg: clamp("sheepLiveWeightKg", next.sheepLiveWeightKg),
    goatLiveWeightKg: clamp("goatLiveWeightKg", next.goatLiveWeightKg),
    cattleLiveWeightKg: clamp("cattleLiveWeightKg", next.cattleLiveWeightKg),
    horseLiveWeightKg: clamp("horseLiveWeightKg", next.horseLiveWeightKg),
    horsePastureFeedShare: clamp("horsePastureFeedShare", next.horsePastureFeedShare),
    camelLiveWeightKg: clamp("camelLiveWeightKg", next.camelLiveWeightKg),
    staplePriceCeiling: clamp("staplePriceCeiling", next.staplePriceCeiling),
    staplePriceFloor: clamp("staplePriceFloor", next.staplePriceFloor),
    stapleSurplusElasticity: clamp("stapleSurplusElasticity", next.stapleSurplusElasticity),
    harvestVariability: clamp("harvestVariability", next.harvestVariability),
    dairyTraditionSource: dairyTraditionSourceMode(next.dairyTraditionSource),
    guildSpendRate: clamp("guildSpendRate", next.guildSpendRate),
    guildReserveMonths: clamp("guildReserveMonths", next.guildReserveMonths),
    candleDemand: candleDemandMode(next.candleDemand),
    ruralTallowCandles: ruralTallowCandlesMode(next.ruralTallowCandles),
    candleKgPerPerson: clamp("candleKgPerPerson", next.candleKgPerPerson),
    waxCandleKgPerPerson: clamp("waxCandleKgPerPerson", next.waxCandleKgPerPerson),
    ruralChandlersPerThousand: clamp("ruralChandlersPerThousand", next.ruralChandlersPerThousand),
    wageSubsistenceMultiple: clamp("wageSubsistenceMultiple", next.wageSubsistenceMultiple),
    cheeseMakingDaysPerMilkLot: clamp("cheeseMakingDaysPerMilkLot", next.cheeseMakingDaysPerMilkLot),
    ruralCheeseEatShare: clamp("ruralCheeseEatShare", next.ruralCheeseEatShare),
    dairyTraditionHalfLifeYears: clamp("dairyTraditionHalfLifeYears", next.dairyTraditionHalfLifeYears),
    animalProteinCapGramsPerDay: clamp("animalProteinCapGramsPerDay", next.animalProteinCapGramsPerDay),
    cheeseStorageLossPerMonth: clamp("cheeseStorageLossPerMonth", next.cheeseStorageLossPerMonth),
    cheesePriceElasticity: clamp("cheesePriceElasticity", next.cheesePriceElasticity),
    surplusRuralWeight: clamp("surplusRuralWeight", next.surplusRuralWeight),
    surplusReserveFactor: clamp("surplusReserveFactor", next.surplusReserveFactor),
    harvestReserveMonths: clamp("harvestReserveMonths", next.harvestReserveMonths),
    merchantProfitShare: clamp("merchantProfitShare", next.merchantProfitShare),
    merchantProfitUse: profitUse(next.merchantProfitUse),
    merchantReserveYears: clamp("merchantReserveYears", next.merchantReserveYears),
    characterReserve: characterReserveMode(next.characterReserve),
    rulerReserveYears: clamp("rulerReserveYears", next.rulerReserveYears),
    officeReserveYears: clamp("officeReserveYears", next.officeReserveYears),
    commanderReserveYears: clamp("commanderReserveYears", next.commanderReserveYears),
    commonReserveYears: clamp("commonReserveYears", next.commonReserveYears),
    heirlessEstate: heirlessEstateMode(next.heirlessEstate),
    estateClaimMonths: clamp("estateClaimMonths", next.estateClaimMonths),
    stateBudgetIncome: stateBudgetIncomeMode(next.stateBudgetIncome),
    guildMasterSeat: guildMasterSeatMode(next.guildMasterSeat),
    guildMasterIncome: guildMasterIncomeMode(next.guildMasterIncome),
    guildMasterWorkshopShare: clamp("guildMasterWorkshopShare", next.guildMasterWorkshopShare),
    guildMasterRetireRatio: clamp("guildMasterRetireRatio", next.guildMasterRetireRatio)
  };
  worldSettings.setItem(MARKET_SETTINGS_KEY, JSON.stringify(settings));
  return settings;
}

/** Distance between market centres at map generation: it scales with map size over the burg count. */
export function getMarketGenerationSpacing(graphWidth: number, graphHeight: number, burgSlots: number): number {
  return ((graphWidth + graphHeight) * 2) / pow(Math.max(1, burgSlots), 0.6);
}

/** Whether a market repays the farms' grain credit in this calendar month. */
export function isGrainRepaymentMonth(calendarMonth: number): boolean {
  return getMarketSettings().grainRepayment === "monthly" || QUARTER_DAY_MONTHS.includes(calendarMonth);
}
