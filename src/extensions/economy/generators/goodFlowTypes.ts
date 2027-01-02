import type { FaunaCohorts } from "./faunaPopulationTypes";
import type { CraftKnowledgeDomain } from "./guildKnowledgeTypes";

export type GoodFlowDirection = "source" | "sink" | "transfer";
export type GoodFlowCategory =
  | "ruralHarvest"
  | "ruralCraft"
  | "clearanceSupply"
  | "mineSupply"
  | "smelterSupply"
  | "burgCraft"
  | "importArrival"
  | "householdFood"
  | "householdTextiles"
  | "householdHeating"
  | "livestockFeed"
  | "recipeInput"
  | "construction"
  | "smelting"
  | "minting"
  | "military"
  | "marketInvestment"
  | "shipbuilding"
  | "exportDeparture"
  | "spoilage"
  | "burgDemand"
  | "funeral"
  | "navyExport"
  | "navyImport"
  /** Hides and tallow sold off the map from a port market, and the foreign goods taken for them (byproductExport.ts). */
  | "stapleExport"
  | "stapleImport"
  /** Beeswax beyond a market's keep paid to the church as wax rent (byproductExport.ts, docs/plan/wax-tithe.md). */
  | "waxTithe"
  | "luxuryPurchase"
  | "characterLuxury"
  /** Goods an undetailed lord's household buys from its purse (lordHouseholds.ts). */
  | "lordHousehold"
  /** Timber recovered by breaking up a one-way river craft at its destination. */
  | "vesselSalvage"
  /** Clean empty casks, pots or bottles beyond the market's refilling put back in its stock (returnableContainers.ts). */
  | "containerReturn"
  /** Ash of the town hearths bought from the households for the market (hearthAsh.ts). */
  | "hearthAsh"
  /** Glass from the market's forest glasshouses (forestGlasshouses.ts). */
  | "forestGlass"
  /** Tar from the market's pine-forest kilns (forestTarKilns.ts). */
  | "forestTar"
  /** Art and jewels an owner short of money sold back to a market (collectionSales.ts). */
  | "collectionSale"
  /** Finished weapons stolen from an unsold market stock (armsTheft.ts). */
  | "theft"
  /** Horses and other uneaten live animals above a market's keep taken back to the farms' work (markets-generator.ts). */
  | "farmReturn"
  /** Slaughter byproducts retained directly on farms (salve, cart grease, home-dipped candles, draft harness leather). */
  | "farmRetention"
  /**
   * A town's production cycle keeps what its workshops make (and its local resource bonus) on its own shelf
   * (`BurgProductionState.inventory`) until the cycle sells it to the market. Recorded as `transfer`, so the market
   * balance, the prices and the annual balance do not count them: the shelf is outside the markets' stock.
   */
  | "burgShelfMade"
  /** Units a town's workshop took from its own shelf as a recipe input (`relatedGoodId` is what it made). */
  | "burgShelfUse"
  /** Units left on a town's shelf that the market neither bought nor took on consignment, dropped with the shelf. */
  | "burgShelfUnsold";

export interface GoodFlowRecord {
  /** Recorded source cell; absent for legacy stock, imports and unknown origins. */
  readonly livestockSourceCellId?: number;
  readonly livestockCohorts?: FaunaCohorts | null;
  /** Persistent transit-lot references; filled on export, consumed on arrival/loss. */
  readonly livestockCargoIds?: string[];
  /** Explicit live ownership transfer, never inferred from a recipe purchase. */
  readonly livestockBuyerId?: string;
  readonly livestockSellerId?: string;
  readonly livestockOwnerOpeningUnits?: number;
  readonly livestockOwnerLocationId?: string;
  readonly direction: GoodFlowDirection;
  readonly category: GoodFlowCategory;
  readonly goodId: number;
  readonly units: number;
  readonly marketId?: number;
  readonly burgId?: number;
  readonly guildDomain?: CraftKnowledgeDomain;
  /** Recipe output Good when this is a manufacturing input. */
  readonly relatedGoodId?: number;
  /**
   * The units never stood in the market's stock (cloth a farm family or a commissioned weaver wove and sewed at once, sand a glasshouse dug):
   * a use of the good, but no draw on the market, so it is not demand for its price.
   */
  readonly offMarket?: true;
}
