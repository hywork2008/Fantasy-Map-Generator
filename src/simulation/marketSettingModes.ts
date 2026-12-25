export { LIVESTOCK_ERA_FLOOR_MODES, type LivestockEraFloorMode } from "@/utils/livestockHusbandryPolicy";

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
