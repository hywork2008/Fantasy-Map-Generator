import { PER_PERSON_NEEDS, WARDROBE_CHILD_FACTOR, WARDROBE_POOR_FACTOR } from "@/data/perPersonNeeds";
import {
  BEDDING_CASH_RESERVE_MODES,
  BYPRODUCT_EXPORT_MODES,
  BYPRODUCT_FARMGATE_MODES,
  BYPRODUCT_PRICING_MODES,
  CANDLE_DEMAND_MODES,
  CELL_CHEESE_SALE_MODES,
  CHARACTER_RESERVE_MODES,
  CHEESE_REFERENCE_PRICE_MODES,
  CRAFT_SALE_PAYMENT_MODES,
  DAIRY_DEMAND_MODES,
  DAIRY_TRADITION_SOURCE_MODES,
  FEED_CRISIS_BUDGET_MODES,
  FEED_SHORTFALL_RESPONSE_MODES,
  FEED_SHORTFALL_TIMING_MODES,
  FODDER_VALUE_MODES,
  FOOTWEAR_DEMAND_MODES,
  FOREST_TAR_KILN_MODES,
  FREE_GOODS_TOWN_PAYMENT_MODES,
  FUEL_CHOICE_MODES,
  GRAIN_ARBITRAGE_MODES,
  GRAIN_CHURCH_ALMS_MODES,
  GRAIN_DEARTH_EMBARGO_MODES,
  GRAIN_DEBT_REPAYMENT_MODES,
  GRAIN_FEED_MODES,
  GRAIN_MERCHANT_CREDIT_BASES,
  GRAIN_PRICE_DEMAND_MODES,
  GRAIN_PURCHASE_CAP_MODES,
  GRAIN_REPAYMENT_MODES,
  GRAIN_TOWN_RELIEF_MODES,
  GRAIN_TRADE_FINANCE_MODES,
  GRAIN_VILLAGE_LIMIT_MODES,
  GUILD_MASTER_INCOME_MODES,
  GUILD_MASTER_SEAT_MODES,
  GUILD_SURPLUS_USE_MODES,
  HAND_QUERN_SUPPRESSION_MODES,
  HARVEST_TITHE_MODES,
  HARVEST_TITHE_PAYMENT_MODES,
  HAY_CATCH_UP_MODES,
  HAY_PAYMENT_MODES,
  HAY_PLAN_HERD_MODES,
  HAY_TRADE_MODES,
  HEIRLESS_ESTATE_MODES,
  HERD_OFFTAKE_SPREAD_MODES,
  HIRING_BASIS_MODES,
  HOUSEHOLD_GOOD_VALUE_MODES,
  HOUSEHOLD_GOODS_PAYMENT_MODES,
  LEAN_CONDITION_MODES,
  LEAN_CULL_MODES,
  LEAN_DEATH_MODES,
  LIVESTOCK_ERA_FLOOR_MODES,
  LIVESTOCK_ERA_SCALING_MODES,
  MARKET_DISSOLVE_CARGO_MODES,
  MARKET_TOLL_OWNER_MODES,
  MERCHANT_PRODUCTION_ORDER_MODES,
  MERCHANT_PROFIT_USES,
  MINE_HIRING_BASIS_MODES,
  MINE_ROYALTY_OWNER_MODES,
  PEAT_CUT_PLAN_MODES,
  RAW_GOOD_DEMAND_MODES,
  RURAL_DAIRY_USE_MODES,
  RURAL_REST_DAYS_MODES,
  RURAL_TALLOW_CANDLES_MODES,
  RURAL_TOWN_SPENDING_MODES,
  RURAL_WORK_YEAR_MODES,
  SALT_IMPORT_MODES,
  SHEEP_TARGET_RANGE_MODES,
  STATE_BUDGET_INCOME_MODES,
  STATE_RESERVE_FLOOR_MODES,
  TOWN_SURPLUS_SWEEP_MODES,
  URBAN_HARVEST_HELP_MODES,
  WAX_SURPLUS_MODES,
  WOOL_EXPORT_MODES,
  WOOL_HERD_BALANCE_MODES
} from "./marketSettingModes";

/** A numeric setting: its default, and the range and step its value is held to. */
export interface NumberSetting {
  readonly default: number;
  readonly limits: { readonly min: number; readonly max: number; readonly step: number };
}

/** A setting with named modes: its default, the modes, and what removed modes in saved settings are read as. */
export interface ModeSetting<Mode extends string> {
  readonly default: Mode;
  readonly modes: readonly Mode[];
  readonly renamed?: Readonly<Record<string, Mode>>;
}

const number = (fallback: number, min: number, max: number, step: number): NumberSetting => ({
  default: fallback,
  limits: { min, max, step }
});

const mode = <Mode extends string>(
  modes: readonly Mode[],
  fallback: NoInfer<Mode>,
  renamed?: Readonly<Record<string, NoInfer<Mode>>>
): ModeSetting<Mode> => ({ default: fallback, modes, renamed });

/**
 * Every market setting, one entry each: `number(default, min, max, step)` or `mode(modes, default)`. The type, the
 * defaults, the limits, and the reading and saving in marketSettings.ts all follow from it. Maps save the settings in
 * this order, so moving an entry changes the text of what is saved, though not its meaning.
 */
export const MARKET_SETTING_DEFINITIONS = {
  /** A town promoted during the run opens a market only this many generation spacings from every market centre. */
  foundingSpacingFactor: number(1, 0, 3, 0.05),
  /** A market dissolves when its rural purse per head stays below this share of the median market's. */
  dissolveWealthShare: number(0.2, 0, 1, 0.01),
  /** ...for this many consecutive months. */
  dissolveMonths: number(12, 1, 60, 1),
  dissolveCargo: mode(MARKET_DISSOLVE_CARGO_MODES, "windDown"),
  hayTrade: mode(HAY_TRADE_MODES, "marketShortfall"),
  hayPayment: mode(HAY_PAYMENT_MODES, "onCredit"),
  craftSalePayment: mode(CRAFT_SALE_PAYMENT_MODES, "consignment"),
  householdGoodsPayment: mode(HOUSEHOLD_GOODS_PAYMENT_MODES, "countryside"),
  freeGoodsTownPayment: mode(FREE_GOODS_TOWN_PAYMENT_MODES, "townTreasury"),
  grainRepayment: mode(GRAIN_REPAYMENT_MODES, "quarterDays"),
  grainPurchaseCap: mode(GRAIN_PURCHASE_CAP_MODES, "harvestBridge"),
  grainArbitrage: mode(GRAIN_ARBITRAGE_MODES, "merchants"),
  grainDearthEmbargo: mode(GRAIN_DEARTH_EMBARGO_MODES, "on"),
  /**
   * `exempt`: staple grain is not held to the great houses' village limit, like wool and metal.
   * `held`: the earlier rule (docs/plan/grain-price-integration.md §10).
   */
  grainVillageLimit: mode(GRAIN_VILLAGE_LIMIT_MODES, "exempt"),
  grainTradeFinance: mode(GRAIN_TRADE_FINANCE_MODES, "consign"),
  grainPriceDemand: mode(GRAIN_PRICE_DEMAND_MODES, "purse"),
  /** Months over which the share of the grain need left unpaid for want of money is averaged (§10.12). */
  grainUnpaidDemandMonths: number(3, 1, 12, 1),
  /**
   * Grain merchants send no grain to a market whose averaged unpaid share of the need is at least
   * this: its people cannot pay for the grain it already has (§10.12). 1 never stops them.
   */
  grainMerchantUnpaidLimit: number(0.02, 0.01, 1, 0.01),
  grainDebtRepayment: mode(GRAIN_DEBT_REPAYMENT_MODES, "shared"),
  grainTownRelief: mode(GRAIN_TOWN_RELIEF_MODES, "off"),
  grainChurchAlms: mode(GRAIN_CHURCH_ALMS_MODES, "parish"),
  /** With `grainChurchAlms` "parish": the share of the parish's tithe kept as alms, spent within twelve months. */
  churchAlmsShare: number(0.05, 0, 0.33, 0.01),
  grainMerchantCreditBasis: mode(GRAIN_MERCHANT_CREDIT_BASES, "sales"),
  /** With `grainTownRelief` "councils": the relief price as a multiple of the market's base grain price. */
  grainReliefPriceMultiple: number(1.5, 1, 3, 0.05),
  /**
   * With `grainTradeFinance` "merchants": months of the buying market's grain need, at its price,
   * the grain merchants will let it owe (grain-price-integration.md §10.4).
   */
  grainMerchantCreditMonths: number(3, 0, 12, 0.5),
  /**
   * Yearly loss of staple grain, spread over the days it travels between markets (granary shortfall
   * imports, merchant grain and food co-loads). Claridge and Langdon (2011): stored grain lost up to
   * 10% a year (docs/plan/grain-price-integration.md §10.5).
   */
  grainTransitLossPerYear: number(0.1, 0, 0.3, 0.01),
  /**
   * Freight of a wain of grain carted one kilometre by road, per cent of its value; other goods pay
   * by their load. Masschaele (1993): ten miles of road raised the price of wheat about 4%
   * (docs/plan/freight-per-km.md §2).
   */
  landFreightPercentPerKm: number(0.25, 0.02, 1, 0.01),
  /**
   * Freight by sea against the road for the same load and distance. Long sea hauls (Gascon wine,
   * Baltic grain) paid a fifteenth to a fiftieth of the road a kilometre (freight-per-km.md §2).
   */
  seaFreightFactor: number(0.05, 0.01, 0.5, 0.01),
  /**
   * Freight by river against the road for the same load and distance. The 1665 salt granaries of the
   * grandes gabelles paid a fifth (the Seine, upstream and with its tolls) to a tenth (the Loire) of
   * the road a kilometre (freight-per-km.md F3); Masschaele's English accounts put it at a half.
   */
  riverFreightFactor: number(0.2, 0.05, 1, 0.01),
  ruralTownSpending: mode(RURAL_TOWN_SPENDING_MODES, "need"),
  /** Months of their monthly need farm families keep in their purse (one quarter-day term). */
  ruralPurseMonths: number(3, 0.5, 24, 0.5),
  /**
   * Months of their mean monthly income farm families may owe the market for the household goods they take on account
   * (docs/plan/labor-per-good.md §10.32); 0 takes nothing on account.
   */
  ruralGoodsCreditMonths: number(2, 0, 12, 0.5),
  /**
   * Months of their mean monthly income a town's households may owe the market for the household goods they take on
   * account (docs/plan/labor-per-good.md §10.33); 0 takes nothing on account, and they take the rest without paying.
   */
  townGoodsCreditMonths: number(2, 0, 12, 0.5),
  /**
   * Share of the households of a town outside the wine country that buy wine (docs/plan/wine-buyers.md §3.1): a drink of
   * lords, clergy and rich burgesses there. The lower 55% of the English households of 1299 bought none (Horrell 2023);
   * 0.15 is provisional.
   */
  wineBuyerShare: number(0.15, 0, 1, 0.05),
  /** Wine an adult of those households wants in a year, litres; they take only what they pay for. */
  wineBuyerLiters: number(PER_PERSON_NEEDS.importedWine.amount, 0, 365, 5),
  /** How their spending follows the purse above that reserve: 1 spends the purse over `ruralPurseMonths`. */
  ruralSpendElasticityAbove: number(1, 0, 2, 0.05),
  /** ...and below it: under 1, they cut back less than the purse falls and it never pins at zero. */
  ruralSpendElasticityBelow: number(0.5, 0, 2, 0.05),
  /** Multiplier on the per-head need fixed at a market's first month from the `purseShare` amount. */
  ruralTownServices: number(1, 0, 5, 0.05),
  /**
   * That need as kilograms of the staple a person a year at the local price, the same for every market. 0 fixes it
   * market by market from the purse it holds when first asked, which differs by what was bought before
   * (docs/plan/clothing-light-sake-japan.md §5.3).
   */
  ruralTownNeedStapleKg: number(0, 0, 100, 1),
  /** Share of farm families' town budget kept for their payments to the towns; goods from stock take at most the rest. */
  ruralTownPaymentShare: number(0.3, 0, 1, 0.05),
  /** Imputed rent of farm houses, a share of the rural staple value; counted in GDP only (docs/plan/rent-and-services-1300.md §4). */
  ruralImputedRent: number(0.1, 0, 0.3, 0.01),
  /**
   * Extra field labour with no farm tools, a share of the iron-tooled 30 days a hectare; scaled by the
   * missing share of the farm tool stock (docs/plan/iron-distribution.md §5 J-1.4; model, no source).
   */
  farmToolShortfallLabour: number(0.5, 0, 2, 0.05),
  /**
   * Iron of farm tools a cultivated hectare wears out a year, kg; the farms' yearly Tools target
   * (docs/plan/iron-distribution.md §5 J-1.4; Uppland farms, about 100 g a hectare).
   */
  farmToolKgPerHectare: number(0.1, 0, 2, 0.01),
  /**
   * Share of the iron goods' demand a people asks while its state only knows of iron tools (`ironToolsAndDraftAnimals`
   * known); adopted and diffused ask all, locked none (docs/plan/iron-distribution.md §5 J-1 option D1; model).
   */
  ironToolsKnownDemandShare: number(0.1, 0, 1, 0.05),
  /** As `ironToolsKnownDemandShare`, while the state has tried iron tools (`ironToolsAndDraftAnimals` demonstrated). */
  ironToolsDemonstratedDemandShare: number(0.35, 0, 1, 0.05),
  /** Kilograms of tools a town person wears out a year; a set is 500 kg (docs/plan/tools-iron-1300.md). */
  townToolsKgPerPerson: number(PER_PERSON_NEEDS.townTools.amount, 0, 10, 0.1),
  /**
   * Extra craft labour a lot takes with no town tools, a share of the labour with a full town tool stock; scaled by the
   * missing share of the stock (docs/plan/iron-distribution.md §5 J-1.10 option F-town; model, no source).
   */
  townToolShortfallLabour: number(0.5, 0, 2, 0.05),
  /**
   * Share by which an empty town tool stock slows the guilds' technique gain; scaled by the missing share of the stock
   * (docs/plan/iron-distribution.md §5 J-1.10 option F-town; model, no source).
   */
  townToolShortfallTechnique: number(0.5, 0, 1, 0.05),
  /**
   * Months of the town's and farms' Tools a market holds at world birth, as the start grain (docs/plan/iron-distribution.md
   * §5 J-1.11; model).
   */
  startToolsStockMonths: number(12, 0, 36, 1),
  /**
   * Share of a state's start treasury the start Tools of its markets may be worth; a state that cannot pay the whole
   * gets the share it can (docs/plan/iron-distribution.md §5 J-1.11; model, no source).
   */
  startToolsTreasuryShare: number(0.5, 0, 5, 0.05),
  /** Lead a town person's roofs, gutters, pipes and window leads take a year, kg (docs/plan/dyes-lead-pewter-1300.md §3.1; model). */
  townLeadKgPerPerson: number(PER_PERSON_NEEDS.townLead.amount, 0, 1, 0.05),
  /**
   * Lead the village churches' roofs, gutters and window leads take a country person a year, kg, bought by the parish
   * out of its tithe (docs/plan/mineral-earth-composition.md §13; model).
   */
  parishLeadKgPerPerson: number(PER_PERSON_NEEDS.parishLead.amount, 0, 0.5, 0.01),
  /**
   * Stone and brick a resident of a stable town with the Generic housing recipe takes a year, kg: its masons
   * lay this; a housing backlog or a masonry culture takes more (docs/plan/bulk-building-materials-1300.md §4.4; model).
   */
  townMasonryKgPerPerson: number(PER_PERSON_NEEDS.townMasonry.amount, 0, 200, 1),
  /** Pewter dishes and cups a town person replaces a year, kg (same plan §3.2; model). */
  townPewterKgPerPerson: number(PER_PERSON_NEEDS.townPewter.amount, 0, 0.5, 0.01),
  /**
   * New bronze of the bells and castings a person, town or country, takes a year, kg: the Bronze floor
   * (docs/plan/mineral-earth-composition.md §10; model).
   */
  bronzeCastingsKgPerPerson: number(PER_PERSON_NEEDS.bronzeCastings.amount, 0, 0.05, 0.001),
  /** Iron of a State soldier's arms in the armoury, kg (docs/plan/arms-stockpile.md §4.1; assumed). */
  armsKgPerSoldier: number(10, 0, 30, 0.5),
  /** Iron of the militia arms the households keep, kg a person (docs/plan/arms-stockpile.md §4.2; Devon c. 1584). */
  militiaArmsKgPerPerson: number(PER_PERSON_NEEDS.militiaArms.amount, 0, 0.5, 0.002),
  /** Years arms last before they are replaced (docs/plan/arms-stockpile.md §4.1; assumed). */
  armsLifetimeYears: number(PER_PERSON_NEEDS.militiaArms.lifetimeYears, 5, 60, 1),
  /** Years an armoury takes to make up what it lacks (docs/plan/arms-stockpile.md §4.1). */
  armsBuildUpYears: number(10, 1, 30, 1),
  /** Years a horse harness lasts (docs/plan/arms-stockpile.md §4.3; assumed). */
  harnessLifetimeYears: number(PER_PERSON_NEEDS.harness.lifetimeYears, 3, 30, 1),
  saltImports: mode(SALT_IMPORT_MODES, "shortfall"),
  /** Months of their need the markets keep in salt: the summer's pans must carry them from October to June. */
  saltReserveMonths: number(9, 1, 12, 0.5),
  /** Months of their salt need the saltworks sell a market on credit, so summer orders can lay in the reserve. */
  saltCreditMonths: number(7, 0, 12, 0.5),
  /**
   * Share of a saltworks' wholesale price its owner keeps as the rent of the pans: the works sell at no less
   * than their cost over one less this share (docs/plan/labor-per-good.md §10.38).
   */
  saltworksRentShare: number(0.12, 0, 0.3, 0.01),
  /** Sodium share (%) of the grass's dry matter far from the sea (docs/plan/livestock-salt-shortage.md §5.2). */
  inlandHerbageSodium: number(0.07, 0.03, 0.2, 0.01),
  /** Sodium share (%) of the grass's dry matter on the sea shore, from the sea spray. */
  coastalHerbageSodium: number(0.29, 0.1, 0.5, 0.01),
  /** Kilometres inland over which the sea spray's salt in the grass falls by e. */
  seaSprayDecayKm: number(10, 2, 40, 1),
  /** Least sodium share (%) of the grass on dry land (under 300 mm of rain), from salt-loving plants and soils. */
  aridHerbageSodium: number(0.2, 0, 0.5, 0.01),
  /** Share of the herds' body need for salt they take at a salt lick within reach. */
  saltLickShare: number(0.5, 0, 1, 0.05),
  /** Months of their body need for salt the herds' bodies hold before the want shows (§5.4 の1). */
  livestockSaltReserveMonths: number(0.5, 0.1, 2, 0.1),
  /** Share of the milk lost when the herds' salt reserve is spent. */
  saltMilkLoss: number(0.3, 0, 1, 0.05),
  /** Share of the meat and tallow lost when the herds' salt reserve is spent. */
  saltMaxCarcassLoss: number(0.1, 0, 0.5, 0.01),
  /** Share of the year's births lost when the herds' salt reserve was spent all year (§5.4 の5). */
  saltBirthLoss: number(0.3, 0, 1, 0.05),
  /** Share of the salt reserve spent beyond which keepers sell the heads they could not salt (§5.4 の6). */
  saltCullThreshold: number(0.5, 0, 1, 0.05),
  /** Times the body reserve the herds' salt deficit may reach before animals die of the want (§5.4 の7). */
  saltDeathMonths: number(6, 1, 24, 1),
  footwearDemand: mode(FOOTWEAR_DEMAND_MODES, "everyone"),
  /** Pairs of shoes a person wears out a year. */
  footwearPairsPerPerson: number(PER_PERSON_NEEDS.footwear.amount, 0, 4, 0.25),
  /** Leather in the leather goods other than shoes, as a share of the shoes' leather; 0 makes none. */
  leatherGoodsShare: number(0.5, 0, 2, 0.05),
  /** Share of the leather goods cut from sheep- and goatskin, a cowhide for the rest (docs/analytics/farm-leather-20270102.md). */
  sheepGoatLeatherShare: number(0.25, 0, 1, 0.05),
  /** Share of a market's hides that spoil each month of June to August, when tanners work the fields. */
  summerHideLoss: number(0.1, 0, 0.5, 0.01),
  /** The market pays the farm families for the hides, tallow and rennet of their slaughtered stock, or takes them free (docs/plan/byproduct-farmgate.md). */
  byproductFarmgate: mode(BYPRODUCT_FARMGATE_MODES, "pay"),
  /** A managed herd sells its excess evenly over the months left before the January renewal, or a twelfth of what is left each month (docs/plan/herd-offtake-spread.md). */
  herdOfftakeSpread: mode(HERD_OFFTAKE_SPREAD_MODES, "toRenewal"),
  /** The herd a cell cuts hay for: the one it will winter (each species' larger of present and supported heads), or the present one (docs/plan/hay-plan-herd.md). */
  hayPlanHerd: mode(HAY_PLAN_HERD_MODES, "wintered"),
  /** Town adults help with the corn and hay harvest up to a share, and their workshops lose those days, or the period's small share helps with corn only (docs/plan/urban-harvest-help.md). */
  urbanHarvestHelp: mode(URBAN_HARVEST_HELP_MODES, "cornAndHay"),
  /** Hay left uncut for want of hands in its month is cut from the regrowth in later months (docs/plan/hay-catch-up.md). */
  hayCatchUp: mode(HAY_CATCH_UP_MODES, "aftermath"),
  hayCatchUpMonths: number(3, 1, 4, 1),
  /** Rural adults also work the days of the year outside the 140 field days, less housework, for herds, hay and household cloth (docs/plan/rural-work-year.md). */
  ruralWorkYear: mode(RURAL_WORK_YEAR_MODES, "offField"),
  ruralWorkDaysPerYear: number(365, 140, 365, 5),
  ruralChoreDaysPerAdult: number(160, 0, 225, 5),
  /** Sundays and holy days kept from servile work (hay, cloth): by the historical period, or a custom count. */
  ruralRestDays: mode(RURAL_REST_DAYS_MODES, "byPeriod"),
  /** Feed short after pasture, hay and bought hay is made up with oats, barley and pulses from the market granary's spare grain (docs/plan/livestock-feed-shortfall.md). */
  grainFeed: mode(GRAIN_FEED_MODES, "fodderGrains"),
  /** A cell short of feed for a year makes hay on rest days next year ("work") or winters fewer animals ("herd"), drawn at random or fixed (docs/plan/livestock-feed-shortfall.md §7). */
  feedShortfallResponse: mode(FEED_SHORTFALL_RESPONSE_MODES, "random"),
  feedShortfallWorkShare: number(0.5, 0, 1, 0.05),
  /** A cell answering with work mows on rest days from the summer after the short spring, or only from next year's allocation. */
  feedShortfallTiming: mode(FEED_SHORTFALL_TIMING_MODES, "sameSummer"),
  leanCondition: mode(LEAN_CONDITION_MODES, "carcass"),
  /** Months of feed need a herd's body reserve holds before it is wholly spent. */
  leanReserveMonths: number(2, 0.5, 4, 0.5),
  /** Carcass weight lost when the reserve is wholly spent. */
  leanMaxCarcassLoss: number(0.25, 0, 0.5, 0.05),
  /** Most extra grass, as a share of a month's need, lean stock eat in a month to recover. */
  leanRefeedShare: number(0.3, 0, 1, 0.05),
  /** Lean keepers sell the mouths they could not feed, or keep them (docs/plan/livestock-lean-condition.md §7). */
  leanCull: mode(LEAN_CULL_MODES, "unfed"),
  /** Share of the body reserve spent before keepers sell unfed mouths. */
  leanCullThreshold: number(0.25, 0, 1, 0.05),
  /** Stock short beyond the body reserve die, or the deficit stops at the reserve. */
  leanDeaths: mode(LEAN_DEATH_MODES, "die"),
  /** Stock about to be sold unfed are fed beyond the month's feed purse, or not (docs/plan/livestock-feed-shortfall.md §10). */
  feedCrisisBudget: mode(FEED_CRISIS_BUDGET_MODES, "worth"),
  /** Most of the farms' cash spent in a month on feed for stock about to be sold unfed. */
  feedCrisisCashShare: number(0.15, 0, 1, 0.05),
  /** Milk lost when the body reserve is wholly spent (docs/plan/livestock-lean-condition.md §8). */
  leanMilkLoss: number(0.5, 0, 1, 0.05),
  /** Fodder's base value per bale: oats at 4.4 times hay by weight, or the legacy 1 (docs/plan/fodder-value.md). */
  fodderValue: mode(FODDER_VALUE_MODES, "historical"),
  ruralRestDaysCustom: number(97, 0, 150, 1),
  /** Most of a town's adults that go out in a harvest or hay month under cornAndHay. */
  urbanHarvestHelpShare: number(0.5, 0, 1, 0.05),
  /**
   * Person-days a kilogram of the smiths' iron goods takes (Tools, Horseshoes, Nails, Cauldrons, Pewter): the smith's
   * work at a penny a pound, Henry VIII's works 1532-43 (docs/plan/labor-per-good.md §3.1, §8). Pewter is cast; until
   * a source is found it takes the smiths' rate.
   */
  smithIronLaborDaysPerKg: number(0.325, 0.1, 3, 0.005),
  /**
   * Share over what bringing a good costs at which a market without works for it is priced at least
   * (docs/plan/arms-stockpile.md §9.13 H15, H23): at 0 the floor is the trade's break-even and no lot is sent there.
   * 0.1: once the Tools price asked their floor (H40), it gave the iron-poor map 13% more horseshoes and the others
   * no fewer smiths' goods (H43, H44; price-followups-20261221.md §13). Before H40 it only moved the ingots (§7).
   */
  landedCostFloorMargin: number(0.1, 0, 1, 0.01),
  /**
   * Tailor-days a wool wardrobe of tunic, hood and hose takes: the middle of 2-7.5 days read from 14th-century making
   * prices (docs/analytics/craft-gap-20270101.md §5). It was 2.3, a coat's alone.
   */
  tailorLaborDaysPerWardrobe: number(4.75, 0.5, 10, 0.05),
  /** Shoemaker-days a pair of shoes takes: Bristol 1364 piece rates (labor-per-good.md §4, §8). */
  bootsLaborDaysPerPair: number(0.25, 0.1, 2, 0.05),
  /**
   * Person-days to prepare (wash, comb or card) and spin a kilogram of fibre, added to the cloth's weaving and
   * finishing: Datini's process shares on Munro's weaving (labor-per-good.md §6.2). Flax and hemp take the wool's rate.
   */
  spinningLaborDaysPerKg: number(1.2, 0, 3, 0.05),
  /**
   * Person-days to sell 100 kg of the town's bread of the mills' flour, apart from the baking (labor-per-good.md §8
   * item 4). A provisional value: a seller selling about 80 kg a day; no source gives the day's sales.
   */
  breadSellingLaborDaysPer100Kg: number(1.25, 0, 5, 0.05),
  /**
   * Person-days to sell 1,000 L of the town's ale by the jug, apart from the brewing (labor-per-good.md §8 item 4).
   * A provisional value: a tapster selling about 100 L a day.
   */
  aleSellingLaborDaysPer1000L: number(10, 0, 40, 0.5),
  /** Person-days to sell and cart a barrel, apart from the coopering (labor-per-good.md §8 item 4). Provisional. */
  barrelSellingLaborDaysPerBarrel: number(0.25, 0, 2, 0.05),
  /**
   * Person-days of the old-clothes dealers' and menders' work on each wool wardrobe the town's people wear out
   * (labor-per-good.md §8 item 2). Provisional: the tailoring's 4.75 days times Paris 1292's old-clothes dealers to
   * tailors and seamstresses (121 to 227).
   */
  clothesMendingLaborDaysPerWardrobe: number(2.5, 0, 5, 0.1),
  /**
   * Person-days of the cobblers' mending on each pair the town's people wear out (labor-per-good.md §8 item 2).
   * Provisional: a shoemaker's day a pair, the making and the shop, times Paris 1292's cobblers to shoemakers (140 to
   * 226).
   */
  shoeMendingLaborDaysPerPair: number(0.62, 0, 2, 0.01),
  /**
   * Person-days a pair takes a shoemaker's shop besides the making: buying the leather, minding the shop and selling
   * (docs/analytics/shoe-shop-20270101.md). Provisional: with the making's 0.25, a day a pair; England's shoemakers of
   * 1379-81 come to 1.8 days a pair, the mending included.
   */
  shoeShopLaborDaysPerPair: number(0.75, 0, 2, 0.05),
  /**
   * Share of the linen of the town's ordinary (not poor) households washed by paid laundresses (labor-per-good.md §6.3,
   * §10 L5). Provisional: fitted to Paris 1292's laundresses against its shoemakers.
   */
  laundryOutsourcedShare: number(0.1, 0, 1, 0.01),
  /**
   * Person-days to wash a piece of linen (§6.3). Three pieces a penny (Percy household, 1512) at a provisional woman's
   * wage of 1½d a day: 0.22.
   */
  laundryLaborDaysPerPiece: number(0.22, 0, 1, 0.01),
  /**
   * Person-days of a barber's bleeding or shave (§6.3), the waiting at the shop included. Provisional: fitted to Paris
   * 1292's barbers against its shoemakers.
   */
  barberLaborDaysPerVisit: number(0.25, 0, 1, 0.01),
  /** Litres a day of each townsperson's water the water carriers bring (§6.3; PER_PERSON_NEEDS.carriedWater). */
  waterCarriedLitersPerPersonDay: number(PER_PERSON_NEEDS.carriedWater.amount, 0, 20, 0.1),
  /**
   * Person-days to carry 1,000 L of water (§6.3). Provisional: thirty trips a day with a tankard of about 12 L
   * (London, 1276).
   */
  waterCarryingLaborDaysPer1000L: number(2.8, 0, 20, 0.1),
  /**
   * Person-days to carry a tonne of the town's grain and fuel inside the town (§6.3): a quarter of wheat (218 kg) for
   * about a penny (London 1300-01) against a labourer's 3-3½d a day (London 1350).
   */
  portageLaborDaysPerTonne: number(1.4, 0, 5, 0.05),
  byproductPricing: mode(BYPRODUCT_PRICING_MODES, "stockAndDemand"),
  rawGoodDemand: mode(RAW_GOOD_DEMAND_MODES, "withProcessingUse"),
  /** Beeswax priced from its stock against the towns' candle targets, or by the legacy rule (docs/plan/wax-pricing.md). */
  beeswaxPricing: mode(BYPRODUCT_PRICING_MODES, "stockAndDemand"),
  /** Wax beyond `waxKeepMonths` of a market's use paid to the church as wax rent, or kept (docs/plan/wax-tithe.md). */
  waxSurplus: mode(WAX_SURPLUS_MODES, "tithe"),
  /** Months of its own use a market keeps of beeswax before the surplus goes to the church. */
  waxKeepMonths: number(12, 0, 60, 1),
  /** Share of the wax beyond `waxKeepMonths` paid to the church each month. */
  waxTitheRate: number(0.1, 0, 0.5, 0.01),
  /**
   * Village shoemakers for each 1,000 farm people, counted in their market's towns; used with `everyone`. The farm
   * families' pair a year takes about 3.4 of them, the shop's days included, and 2 left a quarter of the shoes unmade;
   * England's countryside of 1379-81 had about 6 (docs/analytics/shoe-shop-20270101.md).
   */
  ruralShoemakersPerThousand: number(4, 0, 10, 0.5),
  /**
   * Weight of a rural person against a town person in the wages a market pays from its surplus:
   * carters, threshers and hay hands in its countryside as well as dealers and porters in its towns.
   */
  householdGoodValues: mode(HOUSEHOLD_GOOD_VALUE_MODES, "historical"),
  /** Kilograms of tallow the curriers stuff into a hide of shoe, leather-goods and harness leather; 0 none. */
  curryingTallowKgPerHide: number(2, 0, 6, 0.25),
  /** Rendered tallow a slaughtered cow, sheep or goat gives, as a share of its live weight. */
  tallowLiveWeightShare: number(0.029, 0, 0.06, 0.001),
  /** Kilograms of tallow a year the farms keep from their slaughter to salve a sheep; 0 none. */
  sheepSalveTallowKg: number(0.03, 0, 0.2, 0.01),
  /** Kilograms of tallow a year the farms keep from their slaughter to grease the carts of a horse; 0 none. */
  cartGreaseTallowKg: number(1, 0, 5, 0.1),
  /** Kilograms of tallow a year the farms keep from their slaughter per grown head of cattle (breeding + old) for ox-cart, plow and mill grease; 0 none. */
  oxCartGreaseTallowKg: number(0.15, 0, 2, 0.05),
  /** Cattle hides a year the farms keep from their slaughter per grown head of cattle or horse (breeding + old) for agricultural draft harness and repair; 0 none. */
  farmHarnessLeatherPerHead: number(0.02, 0, 0.2, 0.01),
  /** Barrels of market tallow optionally consumed per barrel of shipbuilding tar for hull graving and launchway grease; 0 none. */
  shipbuildingTallowPerTar: number(0.5, 0, 3, 0.1),
  /** Barrels of soft soap optionally consumed per lot of woolen cloth or blankets for scouring and fulling; 0 none. */
  fullingSoapBarrelsPerLot: number(0.02, 0, 0.2, 0.005),
  /** Cattle hides optionally consumed per lot of forged ironware (0.4x for iron/steel smelting) for forge and furnace bellows; 0 none. */
  bellowsLeatherPerLot: number(0.05, 0, 0.5, 0.01),
  /**
   * Months of the towns' use of hides, tallow and rennet at which their stock prices them at their value. 4 puts
   * Leather at 1.1-1.8 times its value once the town multiplier was gone, inside Rogers's hide prices of 1291-1310
   * (docs/plan/arms-stockpile.md §9.13 H20, docs/analytics/price-followups-20261221.md). With more people to a cow the
   * markets hold about two months, and 4 put the hides near three times their value (farm-leather-20270102.md).
   */
  byproductPriceStockMonths: number(2, 1, 24, 1),
  /**
   * Share of the way to its target the Tallow price goes in a month; other goods go two fifths. The chandlers' vats empty
   * before the autumn killing, and rendered tallow keeps, so whoever holds it evens the year
   * (docs/analytics/price-jumps-20270102.md §4).
   */
  tallowPriceAdjustmentRate: number(0.1, 0.05, 1, 0.05),
  /**
   * Months of a town's essentials (its food at the local retail price and an average month's fuel)
   * its households keep before spending on trades and services (docs/plan/town-household-reserve.md).
   */
  urbanHouseholdReserveMonths: number(6, 0, 12, 0.5),
  /**
   * Yearly death rate of a town's elders at `Burg.coldExposure` 1, a month at 0 °C without heating; children die at
   * half of it, working adults at a tenth. 0.1: four unheated winter months 1 °C colder add 2.6-3.7% to a town's yearly
   * deaths, against 2-3% per 1 °C of winter in northern Sweden, 1749-1859 (Rocklöv et al. 2014) and about 2% in
   * England (Lee 1981, by citation). docs/plan/living-shortfall-penalties.md §4, §7.1.
   */
  coldElderDeathRate: number(0.1, 0, 1, 0.01),
  /** Months a town's households take to buy back missing bedding, on top of its wear. Model value (docs/plan/living-shortfall-penalties.md §3.2). */
  blanketRestoreMonths: number(24, 1, 120, 1),
  /** Months a set of clothes lasts, for what a town's households hold; the yearly need is set apart. Model value (§3.2). */
  clothesLifetimeMonths: number(24, 1, 120, 1),
  /** Months a town's households take to buy back missing clothes, on top of their wear. Model value (§3.2). */
  clothesRestoreMonths: number(12, 1, 120, 1),
  /** Share of the full set below which thin bedding or clothes make a town cold; 0 turns the harm off (§3.3). Poor households made do with straw and old clothes. */
  heldTextileHarmShare: number(0.75, 0, 1, 0.05),
  /** Share of a town's warmth lost with no bedding at all. Model value: no source measures bedding alone (§3.3, §4). */
  blanketColdWeight: number(0.5, 0, 1, 0.05),
  /** Share of a town's warmth lost with no clothes bought at all. Model value (§3.3, §4). */
  clothesColdWeight: number(0.4, 0, 1, 0.05),
  /** Strength (0 to 1) a town's people lose in a month without any staple; a part shortage takes its part. Model value (docs/plan/living-shortfall-penalties.md §3.4). */
  bodyReserveLoss: number(0.5, 0, 1, 0.05),
  /** Strength a town's people regain in a month eaten in full. Model value (§3.4). */
  bodyReserveRecovery: number(0.15, 0.01, 1, 0.01),
  /**
   * How many times the usual a starved town (strength 0) dies of cold, bad water and childhood illness; 1 turns it off.
   * 2 is set by the deaths of a bad year: about 7% more for a tenth and a half less purchasing power, as in England
   * before 1650 (Kelly & Ó Gráda, §4); 3 gave 12-15%. Below the 2.5 to 8.4 times of underweight children (Pelletier et
   * al. 1994), being laid on the whole town.
   */
  weaknessDeathMultiple: number(2, 1, 8, 0.25),
  /**
   * Share of the people a year who die at the deepest hunger, five months without food after their reserve was spent; less
   * in proportion to a shorter hunger past `hungerDeathStartMonths` (hungerDeaths.ts). It covers the illness hunger
   * brings at home; refugees and those they infect are counted apart. Set by the great famine of 1315-17
   * (docs/plan/great-famine-mortality.md §4.4, §11.1).
   */
  hungerDeathRate: number(0.6, 0, 5, 0.05),
  /** Months without food after the reserve is spent before anyone dies of hunger. Set so that one harvest of 70% adds 3.5-14% to a year's deaths (great-famine-mortality.md §4.4). */
  hungerDeathStartMonths: number(2.5, 0, 5, 0.25),
  /** Share of a cell's families with too little land to feed them: about half around 1300 (Titow 1969, great-famine-mortality.md §4.2). */
  landPoorFamilyShare: number(0.5, 0, 1, 0.05),
  /** Share of their bread these families work or pay for. Model value: they held from nothing to just short of enough land, half of it on average or somewhat less (great-famine-mortality.md §4.2). */
  landPoorBoughtShare: number(0.6, 0, 1, 0.05),
  /** Staple price, over the usual one, up to which their wage buys that bread, and past which there is a dearth: long hunger counts only then. Model value (great-famine-mortality.md §4.2). */
  landPoorBearablePrice: number(1.3, 1, 5, 0.1),
  /**
   * Share of a town's people who live by the day and buy less of a dear staple however full the town's purse is. 0: the
   * whole town eats alike out of its purse, as Europe's towns do (docs/plan/famine-mortality-japan.md §4).
   */
  townPoorShare: number(0, 0, 1, 0.05),
  /** Share of their staple these people buy; the rest are the meals that come with their work. Model value (famine-mortality-japan.md §4). */
  townPoorBoughtShare: number(0.6, 0, 1, 0.05),
  /**
   * Share of the land-poor who leave for a town in a year at the deepest hunger, less in proportion to a shorter one, in a
   * dearth. Model value for 20,000 or more of some 190,000 who left Hirosaki's lands in 1783-84; the country people who
   * begged at Europe's towns in 1316 were not counted (docs/plan/famine-mortality-japan.md §7, great-famine-mortality.md §11.1).
   */
  hungerFlightRate: number(0.2, 0, 2, 0.05),
  /**
   * Share of them who die there in a year. Between Kyoto's shelter of 1837-38, where 974 of some 1,480 died in fifteen
   * months, and Kaga's of the 1690s, where 10-25% did (famine-mortality-japan.md §7).
   */
  refugeeDeathRate: number(0.5, 0, 5, 0.05),
  /** Share of a country person's staple that the town's households buy for each of them: two bowls of gruel a day. Model value. */
  refugeeMealShare: number(0.5, 0, 1, 0.05),
  /** Months of their own food the town's households keep back before they give to refugees. Model value. */
  refugeeAlmsKeepMonths: number(1, 0, 12, 0.5),
  /**
   * Share of the townspeople who die in a year of the sickness that refugees as many as they bring, less in proportion to
   * fewer; up to `weaknessDeathMultiple` times as many of the hungry. Model value: famines spread fevers with the people
   * on the move, but no source counts the townspeople who caught them (famine-mortality-japan.md §8).
   */
  refugeeSicknessRate: number(0.05, 0, 1, 0.01),
  /**
   * Share of their work a starved town's craftsmen and builders lose (strength 0); 0 turns it off. 0.3: a fifth less
   * food for three months costs 9% of the work, against 3-5% less output for a tenth less food in Sierra Leone (Strauss
   * 1986). docs/plan/living-shortfall-penalties.md §3.5.
   */
  hungerWorkLoss: number(0.3, 0, 1, 0.05),
  /** Share of the same work lost in a month at 0 °C without heating. Model value (§3.5). */
  coldWorkLoss: number(0.1, 0, 1, 0.05),
  byproductExport: mode(BYPRODUCT_EXPORT_MODES, "staple"),
  /** `staple`: the port markets ship their Beeswax beyond their own use with the hides and tallow; `off`: they keep it. */
  beeswaxExport: mode(BYPRODUCT_EXPORT_MODES, "staple"),
  /**
   * `barter` (default): foreign buyers take the port markets' wool beyond their keep and its domestic keep, and
   * pay in return goods (STAPLE_RETURN_GOODS) of the same value, not in coin, so no money comes in from off the
   * map. They take only as much as the return goods' `byproductReturnMonths` target can hold (docs/plan/wool-closed-market.md §6).
   * `off`: no wool leaves the map.
   */
  // A saved "staple" (the coin wool export, now removed) is the same sale, paid in return goods.
  woolExport: mode(WOOL_EXPORT_MODES, "barterAndCoin", { staple: "barter" }),
  /** Price the foreign buyers pay for wool at a port market, a share of its value. */
  woolExportPriceShare: number(1, 0.5, 1.5, 0.05),
  /**
   * Months of the inland markets' wool use the ports hold back from the foreign buyers, so the
   * once-a-year clip can reach inland weavers all year (docs/plan/wool-domestic-trade.md).
   */
  woolExportDomesticMonths: number(12, 0, 24, 1),
  /**
   * Months of their homes' wool need the farm families keep from the clip before they offer the rest to the
   * market (`keepHomeWool`; docs/plan/labor-per-good.md §10.14). A year's keep left the towns' weavers no wool.
   */
  homeWoolKeepMonths: number(6, 0, 12, 1),
  /**
   * Tolls a cargo pays on a trade between two markets of one state, as a share of its price, in place
   * of the state's sales tax (docs/plan/wool-domestic-trade.md).
   */
  domesticTradeToll: number(0.02, 0, 0.25, 0.005),
  /**
   * Months of its average farmgate buying a market's merchants may owe for cargo from other markets on
   * top of its cash: the buyer's purchase room (docs/plan/trade-buyer-credit.md).
   */
  tradeBuyerCreditMonths: number(1, 0, 6, 0.25),
  /**
   * Share of the sale a town workshop pays when it sells to its own market, in place of the State
   * sales tax and never above it (docs/plan/workshop-toll-war-subsidy.md §2.1).
   */
  craftSaleToll: number(0.01, 0, 0.25, 0.005),
  /**
   * `marketOwner`: the market toll goes to the owner of the town's market right, by default the lord
   * of the town's land (docs/plan/lords-domain.md §4.4). `state`: the earlier rule, the state treasury.
   */
  marketTollOwner: mode(MARKET_TOLL_OWNER_MODES, "marketOwner"),
  /**
   * Share of the grain ground that a town's mills take as multure, paid by the market to the owner of
   * the mill right (docs/plan/lords-domain.md §4.4). 1/16 is Langdon's working national average;
   * tolls ran from 1/32 in the south to 1/13 for northern villeins (Holt 1988). 0 is the earlier rule.
   */
  millMultureShare: number(0.0625, 0, 0.125, 0.0025),
  /**
   * Flour sacks (50 kg, from 62.3 kg of grain) one mill grinds a month, a mill being one pair of stones
   * (docs/plan/town-flour-share.md §2). Langdon (2004): a pair of stones ground 250-500 quarters a year in
   * ordinary work, 73-146 sacks a month; 110 is the middle. 1 is the earlier rule (one recipe a month).
   */
  millSacksPerMonth: number(110, 1, 300, 1),
  /**
   * Flour sacks a pair of stones is counted to grind a month when the towns' and villages' mills are planned
   * (docs/plan/grain-milling-methods.md §14, option C). Langdon's lower rate, 250 quarters a year (73 sacks): the
   * mills were built with slack, so the sources count more of them than full work would need. The monthly grinding
   * still runs at `millSacksPerMonth`.
   */
  millPlanSacksPerMonth: number(73, 1, 300, 1),
  /**
   * The least flux (`cells.fl`) of a brook that turns a village watermill, below the formed rivers'
   * `MIN_FLUX_TO_FORM_RIVER` (30) that FMG draws (docs/plan/grain-milling-methods.md §18). A farm cell on or next to
   * such a brook keeps one pair of stones on it. The village mills are not drawn, so the brooks need not be. 20:
   * about 92% of the countryside's bread lives by water, and the map's watermills outnumber its windmills about
   * 4.5 to 1 (sources: about 5). 30 or more: formed rivers only.
   */
  villageBrookMinFlux: number(20, 2, 30, 1),
  /**
   * How far a town's or a market's yearly new mill plan may stray from the mills it has before they are rebuilt
   * to it, as a share of its pairs of stones (docs/plan/grain-milling-methods.md §20). Within it the mills stand
   * as built; a change of the planning settings replans every mill at once. 0: follow the plan every year.
   */
  millReplanTolerance: number(0.15, 0, 1, 0.05),
  /**
   * Share of the bread they want that households grind at home on querns even where a mill grinds (§14, option A:
   * to keep the multure and the walk; Langdon: querns ground about a fifth). Where querns are forbidden, this times
   * `handQuernSuppressedShare`. The mills are planned and the flour bought for the rest.
   */
  homeQuernShare: number(0.2, 0, 1, 0.05),
  /**
   * Share of the towns' staple, ale left out, the townspeople would eat as bread (docs/plan/grain-milling-methods.md
   * §4.1, decision 1). Bread comes from the market's Flour first, then from grain ground at home on hand querns;
   * what neither covers is eaten as pottage. 0.9: townspeople ate wheaten bread from the bakers (Dyer 2023).
   * Replaces the earlier `townFlourShare`, read from it on older stored settings.
   */
  townBreadDietShare: number(0.9, 0, 1, 0.05),
  /** Grain one person grinds on a rotary hand quern in an hour, kg (§7.2; Peacock 2013: about 4 kg, coarse). */
  handQuernKgPerHour: number(4, 2, 5, 0.5),
  /**
   * Where hand querns are forbidden (§4.2, decision 11; §12.3 for the countryside): nowhere; towns with mills whose
   * mill right a lord holds, and the countryside of markets whose centre's mill right a lord holds; or everywhere.
   */
  handQuernSuppression: mode(HAND_QUERN_SUPPRESSION_MODES, "lordMills"),
  /**
   * Where querns are forbidden, the share of the households' quern grinding that goes on in secret (decision 11;
   * St Albans kept some 80 querns): of their home share (§14) and of the bread the mills could not grind.
   * 0.75 (grain-milling-methods.md §15): the ban takes a quarter of it, so the mills grind about 85% of the bread.
   * To be driven later by how far the people follow their rulers' rules.
   */
  handQuernSuppressedShare: number(0.75, 0, 1, 0.05),
  /**
   * Townspeople a town needs to build a windmill or a horse mill (docs/plan/grain-milling-methods.md §10.2,
   * decision 3: the town's means at generation). Smaller towns keep a watermill where their river turns one and
   * grind the rest on querns. Provisional. Read when the towns' mills are planned.
   */
  millMinTownPeople: number(300, 0, 5000, 50),
  /**
   * Months of the market towns' bread the mills grind ahead (docs/plan/grain-milling-methods.md §11): a market's
   * Flour stock stops the mills at this many months of its towns' flour demand. 1: next month's bread. Earlier the
   * cap was three months of the mills' own capacity, which kept mills grinding past what the towns ate.
   */
  flourStockDemandMonths: number(1, 0.5, 6, 0.5),
  /**
   * The year's mean windmill utilization below which a town builds no windmill (§10.2, decision 3): calm inland
   * basins and lee sides. Provisional. Read when the towns' mills are planned.
   */
  windmillMinMeanUtilization: number(0.4, 0, 1, 0.05),
  /**
   * Share of an undetailed lord's purse its household spends each month at its seat town, split as the
   * Earl of Lancaster's household account of 1313-14 (docs/plan/lords-share.md §2.3). No source fixes
   * the pace; 0.25 keeps about four months of income in hand. 0 is the earlier rule: purses only fill.
   */
  lordPurseMonthlySpend: number(0.25, 0, 1, 0.05),
  /**
   * Share of a lord's household money for luxuries (3% of its spending) that orders works of art: pictures, sculptures
   * and tapestries (docs/plan/artworks-patronage.md §3). No source gives it; half is provisional.
   */
  lordArtShare: number(0.5, 0, 1, 0.05),
  /**
   * Works of art, in pieces of about £16, the churches of a million people order a year, paid by the parish out of its
   * tithe (docs/plan/artworks-patronage.md §4). 5.8: 1,850 parishes with the two images the Exeter statutes of 1287
   * asked for, at some 31s each (3.5 pieces), and 230 religious houses with an altarpiece each (2.3), all replaced once
   * in a hundred years. The years and the image's price are model values.
   */
  churchArtPiecesPerMillion: number(5.8, 0, 50, 0.1),
  /**
   * Part of the market price an owner short of money gets for the jewels and plate, the tapestries, and the pictures
   * and sculptures of a collection; the last where pictures have no market of their own yet, before 1460 in Europe
   * (docs/plan/art-collections.md §4). Their order is in the sources, the shares are provisional.
   */
  jewelryResaleShare: number(0.8, 0, 1, 0.05),
  tapestryResaleShare: number(0.6, 0, 1, 0.05),
  pictureResaleShare: number(0.6, 0, 1, 0.05),
  earlyPictureResaleShare: number(0.2, 0, 1, 0.05),
  /** A person sells from their collection when their purse is under this many months of living; 0 = never (model). */
  collectionSaleMonths: number(3, 0, 24, 1),
  /**
   * What a state pays its court painter a year (docs/plan/art-collections.md §5); a picture is due each time the pay
   * reaches its price. 20 is about £10 (model value). 0 = no court painters.
   */
  courtPainterPay: number(20, 0, 200, 5),
  /** How much more a dead painter's named works sell for from 1460; the first firm record is of Paris about 1750 (model). */
  deadPainterResaleFactor: number(1.5, 1, 5, 0.1),
  /**
   * Share of the rural households' cash income paid each month as rent and banalities to the lords
   * of their land (docs/plan/lords-share.md §2.2). 0.16: of the lords' third of rural income (Campbell
   * 2005), what is left after the demesne's profit and the tithe. 0 is the earlier rule: no rent.
   */
  lordsRentIncomeShare: number(0.16, 0, 0.5, 0.01),
  /**
   * `on`: the farm families pay a tenth of the grain harvest to their market's parish, and the wax
   * tithe stops (it is part of the tithe). `off`: the earlier rule, the wax tithe only.
   */
  harvestTithe: mode(HARVEST_TITHE_MODES, "on"),
  /**
   * `kind`: a tenth of each harvest is set aside as grain before the families store or sell it; the
   * parish sells it to the market and its purse takes the price. `cash`: the families pay a tenth of
   * the harvest's value from their purse.
   */
  harvestTithePayment: mode(HARVEST_TITHE_PAYMENT_MODES, "kind"),
  /**
   * Share of the harvest of the region's main staple set aside in kind for the lords of the land, who sell to the
   * market what it buys; the rest feeds their men in the villages (docs/plan/money-nengu-japan.md §3.1). 0: none.
   */
  landTaxHarvestShare: number(0, 0, 0.7, 0.01),
  /**
   * Longest journey in days a great house carries ordinary wool cloth between markets (the day cap of
   * other goods is 50; docs/plan/wool-cloth-village-trade.md §9). 50 is the earlier rule.
   */
  woolClothMaxTradeDays: number(90, 25, 120, 5),
  /**
   * Longest journey in days a great house carries ore and smelted metal between markets (the day cap of other goods
   * is 50; docs/plan/iron-supply.md §24 option R1). The shipment rule still keeps heavy iron off long land roads, so
   * the longer reach is by sea and river. 50 is the earlier rule.
   */
  metalMaxTradeDays: number(90, 25, 150, 5),
  /**
   * Longest journey in days Charcoal is carried between markets (docs/plan/iron-distribution.md §5 J-1.6 step 2,
   * option L2a). Charcoal crumbles in the cart: an ironmaster sought not to carry it more than five miles (King, A
   * Gazetteer of the British Iron Industry), the Wealden furnaces coaled within three miles, and ten miles (16 km)
   * was a long haul even in 19th-century North America. 16 km is about half a day by cart, so at the default no
   * charcoal goes between markets; the furnaces buy Wood and coal it at the works instead.
   */
  charcoalMaxTradeDays: number(0.5, 0.5, 5, 0.5),
  /**
   * Months of prices the annual crew review of mines, smelters and quarries hires at: the mean price ÷ base value
   * of the last this many production months (docs/plan/iron-supply.md §26.11). 1 is the earlier rule, the price of
   * the month the review falls in.
   */
  extractionHiringPriceMonths: number(6, 1, 12, 1),
  /**
   * Months between the reviews of the mines' and smelters' crews (docs/plan/iron-distribution.md §5 J-1.6 step 2).
   * Reviewed only with the year, a mine that cut its crew for a glut of ore kept it cut for a year after its ore ran
   * out and its price rose to 2.4–2.7 times its value, and hired again a year late. The yearly review is not kept.
   */
  extractionCrewReviewMonths: number(1, 1, 6, 1),
  /**
   * What a smelter's annual crew review looks at (docs/plan/iron-supply.md §26.13). `stockMonths`: the months of
   * demand its market's ingots stand at; `price`: the ingots' price ÷ base value (§26.8), which follows the units
   * sold rather than the stock, so the big piling markets kept their crews and the small ones cut theirs (§26.12).
   */
  smelterHiringBasis: mode(HIRING_BASIS_MODES, "stockMonths"),
  /** `stockMonths`: months of demand in the market's ingot stock up to which a smelter keeps its whole crew. */
  smelterHiringStockMonths: number(2, 0.5, 12, 0.5),
  /**
   * `stockMonths`: months of demand in the market's ingot stock at which a smelter is down to its floor crew
   * (`MINE_MIN_HIRING_SHARE`); between this and `smelterHiringStockMonths` the crew falls in a straight line.
   */
  smelterHiringFloorStockMonths: number(6, 1, 36, 1),
  /**
   * What a mine's annual crew review looks at for the ores it digs (docs/plan/iron-supply.md §26.15).
   * `stockMonths`: the months of demand its market's ore stands at; `price`: the ore's pithead price ÷ base value
   * (§26.7); `smelterCap`: the ore's price, but no more of the crew than the share the smelter on its deposit
   * hires (§26.19), the default: it cut the ore piled on all four test maps. Its other outputs (coal, salt,
   * sulphur...) are hired for by price in every mode. By ore stock the mines kept more men and ore piled as much or
   * more (§26.16).
   */
  mineHiringBasis: mode(MINE_HIRING_BASIS_MODES, "smelterCap"),
  /** `stockMonths`: months of demand in the market's ore stock up to which a mine keeps its whole crew. */
  mineHiringStockMonths: number(2, 0.5, 12, 0.5),
  /** `stockMonths`: months of demand in the market's ore stock at which a mine is down to its floor crew. */
  mineHiringFloorStockMonths: number(6, 1, 36, 1),
  /**
   * Longest journey in days a merchant house of each scale trades between markets (wool cloth and
   * high-value cargo of great houses aside). 12, 25 and 50 are the earlier rule (grain-price-integration.md §10).
   */
  localHouseMaxTradeDays: number(12, 4, 40, 1),
  regionalHouseMaxTradeDays: number(25, 8, 80, 1),
  majorHouseMaxTradeDays: number(50, 20, 150, 5),
  /**
   * `on`: merchants order cloth, garments and blankets for short markets from towns with spare hands
   * where making and carrying them pays, on top of the towns' own caps (docs/plan/merchant-production-orders.md).
   * `off`: towns make only for their own market.
   */
  merchantProductionOrders: mode(MERCHANT_PRODUCTION_ORDER_MODES, "on"),
  /**
   * `on`: the farms of a market's pine forest burn its Tar up to its stock target and its towns do
   * not make it (docs/plan/forest-tar-kilns.md). `off`: the town workshops make it, as before.
   */
  forestTarKilns: mode(FOREST_TAR_KILN_MODES, "on"),
  /** Most barrels of tar one pine-forest farm household burns in a year. */
  tarKilnBarrelsPerHousehold: number(10, 0, 120, 1),
  /** Months of the market's Tar draw the kilns keep in its stock. */
  tarKilnReserveMonths: number(3, 0, 12, 0.5),
  /** Kilograms of pottery a farm person wears out a year, fired by the village kilns outside the market (villageKilns.ts). */
  ruralPotteryKgPerPerson: number(PER_PERSON_NEEDS.ruralPottery.amount, 0, 10, 0.1),
  /**
   * Share of the towns' pottery the village kilns fire and sell into the market; the town potters make the rest
   * (docs/analytics/village-pottery-20270102.md §3). 0 leaves it all to the towns.
   */
  villageKilnTownShare: number(0.75, 0, 1, 0.05),
  /**
   * `mineOwner`: each mine's royalty goes to its owner, set per mine, by default the ruler, or the
   * lord of the land where the capital is smaller than the mine's town (docs/plan/lords-domain.md §4.3).
   * `stateForm`: the earlier rule, the state treasury (the town in a republic or union).
   */
  mineRoyaltyOwner: mode(MINE_ROYALTY_OWNER_MODES, "mineOwner"),
  /** Share of a buying market's shortfall the merchants order each month. */
  merchantOrderShare: number(1, 0, 2, 0.05),
  /** Share of a making market's spare town hands the orders may take. */
  merchantOrderLaborShare: number(0.5, 0, 1, 0.05),
  /** Margin an order needs: the landed cost must stay below the buyer's price times one less this. */
  merchantOrderMinMargin: number(0.1, 0, 0.5, 0.01),
  /**
   * Share of its towns' household cash a Monarchy at war takes in a year as the movables subsidy,
   * one twelfth a month (the urban tenth; docs/plan/workshop-toll-war-subsidy.md §2.2). 0 takes none.
   */
  warSubsidyUrbanShare: number(0.1, 0, 0.5, 0.001),
  /** Share of its countryside's household cash taken the same way (the rural fifteenth). */
  warSubsidyRuralShare: number(0.067, 0, 0.5, 0.001),
  /**
   * Share of a town's carried workshop profit paid each month to its households, out of what its
   * purse holds beyond two months of its craft spending (docs/plan/town-workshop-profit.md). 0 keeps it in the purse.
   */
  townWorkshopProfitShare: number(1, 0, 1, 0.05),
  /** Months of its own use of hides and tallow a port market keeps before selling the rest off the map. */
  byproductExportReserveMonths: number(6, 0, 36, 1),
  /** Share of that surplus a port market ships in a month. */
  byproductExportShare: number(0.2, 0, 1, 0.05),
  /** Months of its own use of a return good below which a port market takes it for its hides and tallow. */
  byproductReturnMonths: number(3, 0, 12, 0.5),
  /** Months of its own use of hides and tallow a market keeps before the rest starts to spoil. */
  byproductKeepMonths: number(12, 0, 60, 1),
  /** Share of the hides and tallow beyond that which spoil each month; 0 none, as before. */
  byproductExcessSpoil: number(0.1, 0, 0.5, 0.01),
  /** `priceShare`: Wood and Peat each take a share of the heat by their price per heat; `cheapest`: all from the cheaper first. */
  fuelChoice: mode(FUEL_CHOICE_MODES, "priceShare"),
  /** Exponent of the price per heat in `priceShare`: a fuel's share goes as price^-k. */
  fuelPriceElasticity: number(4, 1, 20, 1),
  /** `yearlyAverage`: Peat cut to 6 months of the year's mean draw; `smoothedDraw`: of the last months' draw. */
  peatCutPlan: mode(PEAT_CUT_PLAN_MODES, "yearlyAverage"),
  /** `spend`: guilds spend part of their treasury above the working reserve on their town's households each month; `keep`: they keep it. */
  guildSurplusUse: mode(GUILD_SURPLUS_USE_MODES, "spend"),
  /** `annual`: a town's treasury above its comfortable level goes to its market and State at the year's close; `monthly`: each month, before the market settles its consignments. */
  townSurplusSweep: mode(TOWN_SURPLUS_SWEEP_MODES, "monthly"),
  cellCheeseSale: mode(CELL_CHEESE_SALE_MODES, "allMilk"),
  ruralDairyUse: mode(RURAL_DAIRY_USE_MODES, "eat"),
  dairyDemand: mode(DAIRY_DEMAND_MODES, "tradition"),
  cheeseReferencePrice: mode(CHEESE_REFERENCE_PRICE_MODES, "productionCost"),
  beddingCashReserve: mode(BEDDING_CASH_RESERVE_MODES, "buyableWardrobes"),
  stateReserveFloor: mode(STATE_RESERVE_FLOOR_MODES, "incomeOnly"),
  stateReserveYears: number(0.75, 0.25, 3, 0.25),
  stapleCarryoverMonths: number(1, 0, 6, 0.5),
  /**
   * Months of food farm families still hold when their new harvest comes in after a normal year; grain beyond it and the
   * months to that harvest is sold. No source gives the amount (Campbell & Ó Gráda take it as negligible): 3 lets most
   * families through one harvest of 70% and not through two (docs/plan/great-famine-mortality.md §4.1).
   */
  farmGrainCarryoverMonths: number(3, 0, 12, 0.5),
  /** Share of a town person's food taken as grain, ale not included (docs/plan/grain-ration-1300.md §3.1). */
  townGrainDietShare: number(0.75, 0.6, 0.8, 0.05),
  stapleSeasonalRisePerMonth: number(0.025, 0, 0.06, 0.005),
  ruralGoodsStockMonths: number(2, 0.5, 12, 0.5),
  /**
   * The most garden ground a country person gives to flax, for the family's linen and then the towns' weavers. The linen
   * of both takes about 20 m2 at the yield below, more in a cold market (docs/analytics/town-linen-20261230.md §3); 15
   * was set before the linen clothes grew to their present need. No c.1300 plot size was found.
   */
  gardenFibreSquareMetresPerPerson: number(25, 0, 60, 1),
  /** Flax fibre a square metre of garden gives in a year, kg (same plan §3.2; provisional). */
  gardenFibreKgPerSquareMetre: number(0.04, 0.01, 0.1, 0.005),
  /**
   * Wool wardrobes (a suit of tunic, hood and hose, 1.6 kg of cloth) an adult of an ordinary household wears out
   * in a year (docs/plan/per-person-needs.md §7.2, labor-per-good.md §8 item 2).
   */
  woolWardrobesPerAdultYear: number(PER_PERSON_NEEDS.woolClothing.amount, 0.05, 2, 0.01),
  /** Linen wardrobes (shirts and underclothes, 2.16 kg) an adult of an ordinary household wears out in a year. */
  linenWardrobesPerAdultYear: number(PER_PERSON_NEEDS.linenClothing.amount, 0, 2, 0.01),
  /** A child's new clothes over an adult's (size and hand-me-downs; per-person-needs.md §7.2). */
  childWardrobeFactor: number(WARDROBE_CHILD_FACTOR, 0, 1, 0.05),
  /** A poor household's new clothes over an ordinary one's; its share is the town ale's untaxed share. */
  poorWardrobeFactor: number(WARDROBE_POOR_FACTOR, 0, 1, 0.05),
  /**
   * The part of the wool clothes the poorer households wear undyed (docs/plan/dyes-lead-pewter-1300.md
   * §2.3): 46% of the Midland holdings of 1279 were under a quarter virgate (Kosminsky), and the 1363
   * statute held such people to blanket and russet. Russet was cheaply dyed, so this is an upper bound.
   */
  undyedWoolWardrobeShare: number(0.45, 0, 1, 0.05),
  /**
   * The part of the linen clothes (ramie in Japan) the households have dyed with woad (indigo in Japan) after making or
   * buying them. Europe's shirts and underclothes were worn white; Japan's ramie was the outer dress
   * (docs/plan/clothing-light-sake-japan.md §4.1.1).
   */
  dyedLinenWardrobeShare: number(0, 0, 1, 0.05),
  /**
   * Sheep (goats included where they browse) a farming household keeps per rural inhabitant
   * (docs/plan/sheep-target-setting.md). 3.5, within England's 3.4-4.8 a head of c.1300 (Broadberry et al. 2010
   * Table 4, Allen 2005 Table 2), carries the homes' clothes of per-person-needs.md §7.2 without export
   * (labor-per-good.md §10.7). Was 1.3, the home clip of the earlier, smaller clothes.
   */
  sheepPerRuralPerson: number(3.5, 0.5, 6, 0.1),
  /**
   * Range over which the sheep target is summed (docs/plan/sheep-target-setting.md §15-18). "province"
   * (the default) and "state" share the range's sheep target (farm and pastoral flocks) over its cells
   * by the grazing land the other herds leave, so flocks sit where the land is, as the large flocks of
   * c.1300 did on thinly peopled uplands and marshes; herds, pasture and herders stay in their cells.
   * "cell" keeps each cell's target in its own cell.
   */
  sheepTargetRange: mode(SHEEP_TARGET_RANGE_MODES, "province"),
  /**
   * Whether a market's sheep target follows its wool price (docs/plan/wool-closed-market.md §2.1): `marketPrice`
   * moves a factor on it once a year, up when the year's wool was dear (over 1.1 of its value) and down when cheap
   * (under 0.9); `fixed` keeps the target as `sheepPerRuralPerson` sets it.
   */
  woolHerdBalance: mode(WOOL_HERD_BALANCE_MODES, "marketPrice"),
  /** The most the wool herd factor moves in a year (provisional). */
  woolHerdAdjustPerYear: number(0.05, 0, 0.2, 0.01),
  /**
   * A closed market's (no wool-export port) sheep at world birth: its people's wool need times this, over the clip
   * of its flocks at factor 1, sets its herd factor before the herds are placed (labor-per-good.md §10.20). The
   * share above 1 is for the town weavers and the neighbouring markets.
   */
  closedWoolHerdMargin: number(1.1, 1, 2, 0.05),
  /** The lowest herd factor of a closed market (an open market keeps 0.5): the sheep kept for meat, milk and dung. */
  closedWoolHerdFactorMin: number(0.3, 0.05, 0.5, 0.05),
  /**
   * Hectares of woad (Indigo in Japan) per thousand people where it grows (docs/plan/dyes-lead-pewter-1300.md §9).
   * Markets do not trade it, so the area is the least that covers nearly all the dyers use in each market of four
   * European maps, not their mean (docs/analytics/woad-fields-20261231.md).
   */
  woadHectaresPerThousandPeople: number(0.03, 0, 1, 0.01),
  /** Hectares of madder per thousand people where it grows rather than woad: for the red share of the dyers' use there. */
  madderHectaresPerThousandPeople: number(0.02, 0, 1, 0.01),
  /**
   * The part of the dyers' bags that is madder, the red of ordinary cloth, where a market has it; the rest is woad
   * (Indigo in Japan). One merchant sent 52 balets of woad, some 26 bales, and 5 bales of madder from Southampton to
   * Salisbury in 1439-40 (model value, docs/plan/dyes-lead-pewter-1300.md §10). 0 = the cheaper dye alone.
   */
  madderDyeShare: number(0.15, 0, 1, 0.05),
  /** Hybrid era-floor + technology progression scaling for livestock body size, yields and pasture, or fixed baseline settings. */
  livestockEraScaling: mode(LIVESTOCK_ERA_SCALING_MODES, "hybrid"),
  /** Starting era floor for hybrid livestock scaling: map HistoricalPeriod or an explicit raised tier floor. */
  livestockEraFloor: mode(LIVESTOCK_ERA_FLOOR_MODES, "byPeriod"),
  /** Dry matter a grazing animal eats a day, as a share of its live weight (docs/plan/sheep-target-setting.md §11). 2-3% is the usual range; 2% keeps a mature animal, 2.5% is the planning figure for grazing (University of Maryland Extension). */
  grazingDryMatterIntakeShare: number(0.025, 0.015, 0.04, 0.001),
  /** Live weight of a sheep, kg. About 20 kg (44 lb) from sheep bones of 1220-1300 (La Poutre 2017, after Thomas et al.); sheep c.1600 were 60% heavier (Broadberry et al.). */
  sheepLiveWeightKg: number(20, 10, 80, 1),
  /** Live weight of a goat, kg. 25 kg: about a sheep's size (model policy, no source found). */
  goatLiveWeightKg: number(25, 10, 80, 1),
  /** Live weight of a head of cattle, kg. About 177 kg (390 lb), a bull from bones of 1220-1300, nine times a sheep (La Poutre 2017). */
  cattleLiveWeightKg: number(177, 80, 700, 1),
  /** Live weight of a horse, kg. 300 kg: a pony of about 14 hands, the usual height of English horses of 1200-1350 by bones (Exeter Warhorse Project 2022); the weight is model policy. */
  horseLiveWeightKg: number(300, 150, 800, 10),
  /** Share of a horse's dry-matter feed drawn from pasture and hay rather than fodder grain such as oats (docs/plan/sheep-target-setting.md §18). 0.6 gives ~1,643 kg DM/year at 300 kg, near cattle (1,615 kg) and Campbell (2000) livestock units (horse 1.0 vs mature cattle 1.2). */
  horsePastureFeedShare: number(0.6, 0.2, 1, 0.05),
  /** Live weight of a camel, kg. 657 kg keeps the earlier 6,000 kg of feed a year at 2.5% (model policy). */
  camelLiveWeightKg: number(657, 300, 900, 1),
  staplePriceCeiling: number(3, 1.5, 6, 0.1),
  staplePriceFloor: number(0.5, 0.2, 1, 0.05),
  stapleSurplusElasticity: number(-0.5, -2, -0.1, 0.05),
  /** Multiplier on the year-to-year harvest standard deviation; 0 makes every year normal (docs/plan/harvest-weather-variability.md §4.6). */
  harvestVariability: number(1, 0, 2, 0.1),
  /**
   * Year-to-year standard deviation of the salt the sun makes in the pans of lands whose bad years are wet, a share of
   * the normal year; times `harvestVariability` (docs/analytics/price-drivers-20270103.md §4).
   */
  solarSaltVariability: number(0.5, 0, 1, 0.05),
  dairyTraditionSource: mode(DAIRY_TRADITION_SOURCE_MODES, "herdsAndPurchases"),
  /** Share of a guild's treasury above its working reserve spent in its town a month, with `guildSurplusUse` spend. */
  guildSpendRate: number(0.08, 0, 0.5, 0.01),
  /** Months of a Guild Master's stipend a guild keeps before it spends the rest. */
  guildReserveMonths: number(1, 0, 24, 1),
  candleDemand: mode(CANDLE_DEMAND_MODES, "everyone"),
  /** Where rural households make tallow candles when `candleDemand` is `everyone`. */
  ruralTallowCandles: mode(RURAL_TALLOW_CANDLES_MODES, "homeDip"),
  /** Kilograms of candles a person burns a year, with `candleDemand` everyone. */
  candleKgPerPerson: number(PER_PERSON_NEEDS.tallowCandles.amount, 0, 4, 0.25),
  /** Kilograms of wax candles a person's parish burns a year, with `candleDemand` everyone. */
  waxCandleKgPerPerson: number(PER_PERSON_NEEDS.waxCandles.amount, 0, 0.5, 0.01),
  /** Village people dipping candles for each 1,000 farm people, counted in their market's towns. */
  ruralChandlersPerThousand: number(0.5, 0, 5, 0.1),
  /** Craft wage as a multiple of the worker's own staple food bill (docs/plan/per-capita-income-scale.md). */
  wageSubsistenceMultiple: number(5, 1.5, 16, 0.5),
  /** Adult work days to make cheese of one 1,000 L milk lot in its cell (docs/plan/dairy-supply-use.md §7). */
  cheeseMakingDaysPerMilkLot: number(10, 1, 60, 1),
  /**
   * Most of its own milk, as cheese, a farm family eats with `ruralDairyUse` eat; the rest it sells. It was 0.5, to leave
   * the towns some of a need of 25 kg a head that the herds could not meet; the need follows the milk now, and the cap
   * only had the farms buy back their own cheese on account (docs/analytics/farm-cheese-20270102.md).
   */
  ruralCheeseEatShare: number(1, 0, 1, 0.05),
  /**
   * Most of their land's honey the farm families eat; they sell the rest (docs/plan/wine-buyers.md §8). With no limit
   * their kilogram a head took 84% of it, and the towns and mead-makers went short at 1.8 times the value.
   */
  ruralHoneyEatShare: number(0.5, 0, 1, 0.05),
  /** Half-life of the dairy tradition, years. */
  dairyTraditionHalfLifeYears: number(10, 1, 50, 1),
  /** Most animal protein (meat, cheese, milk) a person eats a day, g; dairy demand above it is dropped. */
  animalProteinCapGramsPerDay: number(30, 5, 80, 1),
  /** Share of a market's stored cheese lost a month in a temperate store, raised by warmth and damp. */
  cheeseStorageLossPerMonth: number(0.02, 0, 0.1, 0.005),
  /** Own-price elasticity of cheese demand. */
  cheesePriceElasticity: number(-0.8, -2, 0, 0.1),
  surplusRuralWeight: number(1, 0, 1, 0.05),
  /** Cash a market keeps before paying out its surplus, per member-town population point, as times the town working cash. */
  surplusReserveFactor: number(0.25, 0, 2, 0.05),
  /**
   * Months ahead of its harvest buying a market keeps in cash before paying out its surplus: the
   * farmgate payments it made in those calendar months a year ago (docs/plan/harvest-cash-reserve.md).
   */
  harvestReserveMonths: number(4, 0, 12, 1),
  /** Share of that payout the market's manager and rival merchants take as profit. */
  merchantProfitShare: number(1 / 3, 0, 1, 0.01),
  merchantProfitUse: mode(MERCHANT_PROFIT_USES, "houseCapital"),
  /** Years of living costs a market merchant keeps before spending the rest of its wealth. */
  merchantReserveYears: number(0.25, -5, 10, 0.25),
  /** Reserve years by lifestyle tier, or five years for all but the merchants (docs/plan/character-reserve.md). */
  characterReserve: mode(CHARACTER_RESERVE_MODES, "byTier"),
  /** Years of living costs kept, with `characterReserve` byTier; below 0 counts as 0 until borrowing exists. */
  rulerReserveYears: number(0, -5, 10, 0.25),
  officeReserveYears: number(0.5, -5, 10, 0.25),
  commanderReserveYears: number(0, -5, 10, 0.25),
  commonReserveYears: number(0.25, -5, 10, 0.25),
  /** A dead character's unclaimed cash paid to their town's households, or kept (docs/plan/heirless-estates.md). */
  heirlessEstate: mode(HEIRLESS_ESTATE_MODES, "town"),
  /** Months an estate waits for a living child before it goes to the town. */
  estateClaimMonths: number(12, 0, 120, 1),
  /** The revenue a state's court, officers and departments are budgeted from (docs/plan/state-budget-income.md). */
  stateBudgetIncome: mode(STATE_BUDGET_INCOME_MODES, "allRevenue"),
  /** Guild masters in any craft whose workshops keep one, or smiths in every metallurgy town (docs/plan/guild-master-workshop.md). */
  guildMasterSeat: mode(GUILD_MASTER_SEAT_MODES, "byWorkshop"),
  /** A guild master's income: a share of their workshops' margin, or the guild's fixed stipend. */
  guildMasterIncome: mode(GUILD_MASTER_INCOME_MODES, "workshop"),
  /** Share of a domain's monthly craft margin at a Burg its guild master earns. */
  guildMasterWorkshopShare: number(0.3, 0, 1, 0.05),
  /** Earnings, as a share of a master's living cost, under which a master gives up the office. */
  guildMasterRetireRatio: number(0.5, 0, 1, 0.05)
};
