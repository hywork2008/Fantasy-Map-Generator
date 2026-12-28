import { getGoods, getMarkets, getSaltworks, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { isRepairAtVersion, markRepairAtVersion } from "@/simulation/loadRepairs";
import { DEFAULT_ECONOMY_REGION_PROFILE } from "@/types/economyRegion";
import { migrateFarmToolStock } from "./generators/farmToolsDemand";
import {
  migrateAlloySteelGoods,
  migrateBarillaGood,
  migrateBeeswaxByproduct,
  migrateBulkBuildingValues,
  migrateCastileSoapGood,
  migrateChemMedGoods,
  migrateColdLandShoreDeposits,
  migrateCopperCharcoalValues,
  migrateCostShareValues,
  migrateDyeCropGoods,
  migrateDyedWoolClothGoods,
  migrateElectricalGoods,
  migrateElectrolyticIndustryGoods,
  migrateFoodProcessingLotContracts,
  migrateFreshFoodTags,
  migrateGrapesGood,
  migrateHearthAshGoods,
  migrateHoneyForageLands,
  migrateHorseshoeCategory,
  migrateIndustrialSteamGoods,
  migrateInkBarrel,
  migrateLeatherByproduct,
  migrateLeatherGoods,
  migrateLegacyOreIngotGoods,
  migrateLinen1300Values,
  migrateLinenBale,
  migrateLinenGarmentGoods,
  migrateLiveAnimalTags,
  migrateLiveCatsGood,
  migrateLiveDogsGood,
  migrateLivestock1300Values,
  migrateLivestockFeedDemand,
  migrateMeadGood,
  migrateMeasuredCargoSlots,
  migrateMeatGood,
  migrateMedievalArmourGoods,
  migrateMercuryChainGoods,
  migrateNaturalGasChainGoods,
  migrateOliveSoapRecipe,
  migrateOrdinaryWoolGoods,
  migratePeatFuelValue,
  migratePerennialFruitGoods,
  migratePetroleumChainGoods,
  migratePewterGood,
  migratePhosphateGoods,
  migratePomaceDistillationGoods,
  migrateRaisinsGood,
  migrateRennetBarrel,
  migrateRennetCalfContract,
  migrateShipValue,
  migrateSmeltedMetalValues,
  migrateSmeltingFuelAndAshGoods,
  migrateSoap1300,
  migrateStapleCropGoods,
  migrateSyntheticAmmoniaGoods,
  migrateTallowByproduct,
  migrateTallowCandleGoods,
  migrateTarredRopes,
  migrateTextileQualityGoods,
  migrateUntaxedSaltValue,
  migrateWage1300Values,
  migrateWardrobeWeight,
  migrateWeightRepricing,
  migrateWineRecipe,
  migrateWoodPhysicalRecipes,
  migrateWool1300Values,
  migrateWoolBlanketGoods,
  migrateWoolClothYield
} from "./generators/goods-generator";
import { MetallurgWork } from "./generators/metallurgWork";
import { MineOperations } from "./generators/mineOperations";
import { migrateDepositYieldScales } from "./generators/mineralResources";
import { migrateLegacyPlayerGrainInventory } from "./generators/playerCommerce";
import { getSaltworksOwner } from "./generators/saltOwnership";
import { migrateLegacyGrainInventory } from "./generators/stapleCropInventory";

/**
 * Migrations of a loaded Economy that need the live world (the goods catalog, the markets, the
 * people), so they cannot run on the decoded slice like archiveMigrations.ts
 * (docs/plan/load-migration.md §4.4). Each runs after `world.replace` only while the version this
 * world records in `world.options.loadRepairs` (the record the load repairs share, simulation/loadRepairs.ts)
 * is older than its own, then records its version: a saved and reloaded world does not run it again.
 * A newly generated economy records every version (markLoadedWorldMigrationsCurrent).
 *
 * Bump a version when its migration gains a step, and run only the added step for a world at the
 * previous version. Readers (generators, settlements, editors) take the current shape as given.
 */
export interface LoadedWorldMigration {
  /** Stored in world.options.loadRepairs. */
  readonly id: string;
  readonly version: number;
  /** True when it rewrote something. */
  readonly run: () => boolean;
}

/**
 * Goods-catalog migrations, oldest first, as version 1 of `economy.goodsCatalog`. Each step
 * returns true when it actually rewrote something; if any did, the caller re-syncs Goods and
 * re-prices markets once. Order matters where one step's output is another's input (the metals
 * chain before the smelting fuel/ash split, the crop goods before the fresh-food tags).
 * docs/plan/economy-coupling-audit.md T5.
 */
const GOODS_CATALOG_STEPS: readonly (() => boolean)[] = [
  migrateLegacyOreIngotGoods,
  migrateLiveCatsGood,
  migrateLiveDogsGood,
  migrateIndustrialSteamGoods,
  migrateChemMedGoods,
  migratePhosphateGoods,
  migrateSyntheticAmmoniaGoods,
  migrateElectricalGoods,
  migrateElectrolyticIndustryGoods,
  migrateAlloySteelGoods,
  migrateMercuryChainGoods,
  migratePetroleumChainGoods,
  migrateNaturalGasChainGoods,
  migrateGrapesGood,
  migratePerennialFruitGoods,
  migrateRaisinsGood,
  migrateStapleCropGoods,
  migrateWineRecipe,
  migrateSmeltingFuelAndAshGoods,
  migrateSmeltedMetalValues,
  migratePomaceDistillationGoods,
  migrateFoodProcessingLotContracts,
  migrateFreshFoodTags,
  migrateLiveAnimalTags,
  migrateLinenBale,
  migrateInkBarrel,
  migrateBeeswaxByproduct,
  migrateRennetBarrel,
  migrateRennetCalfContract,
  migrateLeatherByproduct,
  migrateTallowByproduct,
  migrateMeasuredCargoSlots,
  migrateWeightRepricing,
  migrateTextileQualityGoods,
  migrateLinenGarmentGoods,
  migrateOrdinaryWoolGoods,
  migrateLivestockFeedDemand,
  migrateWoolBlanketGoods,
  migrateWoodPhysicalRecipes,
  migrateHearthAshGoods,
  migratePeatFuelValue,
  migrateMeatGood,
  migrateUntaxedSaltValue,
  migrateHoneyForageLands,
  migrateColdLandShoreDeposits,
  // docs/plan/mead.md: after Honey has its lands, add Mead on this save's Honey and Barrels ids.
  migrateMeadGood,
  migrateBarillaGood,
  // docs/plan/castile-soap.md: after Barilla, add the hard soap as its own good and take the
  // barilla recipe saves of docs/plan/barilla-soap.md gave Soap.
  migrateCastileSoapGood,
  // docs/plan/soap-by-period.md §3.2: olive oil soap is Castile Soap, not the soft soap.
  migrateOliveSoapRecipe,
  migrateLeatherGoods,
  // docs/plan/candle-split.md: the homes' tallow candles apart from the wax Candles.
  migrateTallowCandleGoods,
  // docs/analytics/wool-sources-20261117.md: 4 lots of wool a lot of cloth, not 6.
  migrateWoolClothYield,
  // docs/plan/wage-multiple-1300.md §4: values that fit materials and labour at the 1300 wage.
  migrateWage1300Values,
  // docs/plan/wool-chain-prices-1300.md §3: wool at the c.1300 price of the wool in cheap cloth.
  migrateWool1300Values,
  // docs/plan/livestock-values-1300.md §3: livestock at c.1300 English prices.
  migrateLivestock1300Values,
  // docs/plan/soap-value-1300.md §3: soft soap of half a barrel of tallow, at c.1300 prices.
  migrateSoap1300,
  // docs/plan/iron-uses-1300.md §7.5: horseshoes a utility good, essential in war, not military.
  migrateHorseshoeCategory,
  // docs/plan/dyes-lead-pewter-1300.md §2.1: Dyes into the field crops Woad and Madder, and Kermes.
  migrateDyeCropGoods,
  // Same plan §2.2-§2.3: dyed wool cloth, the undyed cloth and clothes, and scarlet.
  migrateDyedWoolClothGoods,
  // Same plan §3.2: the town households' pewter, of tin and lead.
  migratePewterGood,
  migrateMedievalArmourGoods
];

/**
 * Steps added after version 1, run on a world at version 1 as well as on an unversioned one
 * (load-migration.md §6: a new goods migration raises the version and runs only on older worlds).
 */
const GOODS_CATALOG_STEPS_V2: readonly (() => boolean)[] = [
  // docs/plan/town-demand-coverage.md §7: hemp rope tarred, the coil at 6.
  migrateTarredRopes
];

/** Steps added after version 2. */
const GOODS_CATALOG_STEPS_V3: readonly (() => boolean)[] = [
  // docs/plan/ship-value.md §6.6: Nails for the yards, the ships at their materials and shipwrights,
  // the 200 kg set of sails.
  migrateShipValue
];

/** Steps added after version 3. */
const GOODS_CATALOG_STEPS_V4: readonly (() => boolean)[] = [
  // docs/plan/labor-per-good.md §10.15: the ordinary wardrobe of 1.6 kg of cloth, not 4.
  migrateWardrobeWeight
];

/** Steps added after version 4. */
const GOODS_CATALOG_STEPS_V5: readonly (() => boolean)[] = [
  // docs/plan/labor-per-good.md §10.19: values at materials and today's labour, the cost at 85% of the value.
  migrateCostShareValues
];

/** Steps added after version 5. */
const GOODS_CATALOG_STEPS_V6: readonly (() => boolean)[] = [
  // docs/plan/charcoal-value-1300.md §4.3.4: copper and bronze over the copper furnaces' 1300 charcoal, for maps
  // made with Charcoal already at 0.05.
  migrateCopperCharcoalValues
];

/** Steps added after version 6. */
const GOODS_CATALOG_STEPS_V7: readonly (() => boolean)[] = [
  // docs/plan/bulk-building-materials-1300.md §4.1, §4.5, §4.7: the bulky building materials at their c.1300 prices,
  // and their freight by weight.
  migrateBulkBuildingValues,
  migrateMeasuredCargoSlots
];

/** Steps added after version 7. */
const GOODS_CATALOG_STEPS_V8: readonly (() => boolean)[] = [
  // docs/analytics/linen-value-1300-20261228.md: Linen and Linen Garments at c.1300 values, Aketon made of Cloth.
  migrateLinen1300Values
];

/** Saltworks saved before the title (`owner`) and the settlement owner of the month existed. */
function migrateSaltworksOwnership(): boolean {
  let changed = false;
  for (const operation of getSaltworks()) {
    if (operation.owner === undefined) {
      operation.owner = { kind: "state", id: operation.stateId };
      changed = true;
    }
    if (!operation.settlementOwner && operation.monthlyOutputBags > 0) {
      operation.settlementOwner = { ...getSaltworksOwner(operation) };
      changed = true;
    }
  }
  return changed;
}

/** Market granaries saved as one aggregate Grain stock become Wheat lots. */
function migrateMarketGrainInventories(): boolean {
  const wheat = getGoods().find(good => good.name === "Wheat");
  if (!wheat) return false;
  let changed = false;
  for (const market of getMarkets()) {
    if (market.foodLedger && migrateLegacyGrainInventory(market.foodLedger, wheat.i)) changed = true;
  }
  return changed;
}

export const ECONOMY_LOADED_WORLD_MIGRATIONS = {
  saltworksOwnership: { id: "economy.saltworksOwnership", version: 1, run: migrateSaltworksOwnership },
  goodsCatalog: {
    id: "economy.goodsCatalog",
    version: 8,
    run: () => {
      const options = getWorldContext().options;
      // Every step so far brings an older European catalogue up to date, prices included; catalogues of another
      // economy region are younger than all of them (docs/plan/economy-region-profile.md §3.5). A later step that
      // adds a good or changes a unit is for every region and runs before this line; one that moves a European
      // price stays after it.
      if (getEconomyRegionProfile() !== DEFAULT_ECONOMY_REGION_PROFILE) return false;
      const after = (version: number) =>
        [
          GOODS_CATALOG_STEPS_V2,
          GOODS_CATALOG_STEPS_V3,
          GOODS_CATALOG_STEPS_V4,
          GOODS_CATALOG_STEPS_V5,
          GOODS_CATALOG_STEPS_V6,
          GOODS_CATALOG_STEPS_V7,
          GOODS_CATALOG_STEPS_V8
        ]
          .slice(version - 1)
          .flat();
      const steps = isRepairAtVersion(options, "economy.goodsCatalog", 7)
        ? after(7)
        : isRepairAtVersion(options, "economy.goodsCatalog", 6)
          ? after(6)
          : isRepairAtVersion(options, "economy.goodsCatalog", 5)
            ? after(5)
            : isRepairAtVersion(options, "economy.goodsCatalog", 4)
              ? after(4)
              : isRepairAtVersion(options, "economy.goodsCatalog", 3)
                ? after(3)
                : isRepairAtVersion(options, "economy.goodsCatalog", 2)
                  ? after(2)
                  : isRepairAtVersion(options, "economy.goodsCatalog", 1)
                    ? after(1)
                    : [...GOODS_CATALOG_STEPS, ...after(1)];
      // Never short-circuits: a later step may still have work after an earlier one returned true.
      let changed = false;
      for (const step of steps) if (step()) changed = true;
      return changed;
    }
  },
  grainInventory: { id: "economy.grainInventory", version: 1, run: migrateMarketGrainInventories },
  playerGrainInventory: { id: "economy.playerGrainInventory", version: 1, run: migrateLegacyPlayerGrainInventory },
  // docs/plan/iron-supply.md §4 option B: iron showing at the surface inside a State is known and worked.
  knownSurfaceDeposits: {
    id: "economy.knownSurfaceDeposits",
    version: 1,
    run: () => MineOperations.openKnownSurfaceDeposits() > 0
  },
  // docs/plan/iron-supply.md §26.23: a laterite's nickel and a chromite's iron at their ores' grades.
  depositYieldScale: { id: "economy.depositYieldScale", version: 1, run: migrateDepositYieldScales },
  // docs/plan/iron-distribution.md §5 J-1.4: agTechStock is the farm tool stock, full at the start.
  farmToolStock: { id: "economy.farmToolStock", version: 1, run: migrateFarmToolStock },
  metallurgUnitScale: {
    id: "economy.metallurgUnitScale",
    version: 1,
    run: () => {
      const harnesses = MetallurgWork.migrateLegacyHarnessUnitScale();
      return MetallurgWork.migrateLegacyToolsUnitScale() || harnesses;
    }
  },
  // docs/plan/arms-stockpile.md §4.5: the State armoury counts `armsKgPerSoldier` of iron a soldier.
  armsStockpile: { id: "economy.armsStockpile", version: 1, run: () => MetallurgWork.migrateLegacyArmsStockpileScale() }
} as const satisfies Record<string, LoadedWorldMigration>;

export type EconomyLoadedWorldMigrationKey = keyof typeof ECONOMY_LOADED_WORLD_MIGRATIONS;

/**
 * Runs one migration if this world is older than it, and records its version. An Economy not
 * generated yet (an empty goods catalog) is left alone and unrecorded: its generation records the
 * current versions (load-migration.md §8.3).
 */
export function runLoadedWorldMigration(key: EconomyLoadedWorldMigrationKey): boolean {
  const migration: LoadedWorldMigration = ECONOMY_LOADED_WORLD_MIGRATIONS[key];
  const options = getWorldContext().options;
  if (isRepairAtVersion(options, migration.id, migration.version) || !getGoods().length) return false;
  const changed = migration.run();
  markRepairAtVersion(options, migration.id, migration.version);
  return changed;
}

/** A newly generated Economy is already in the current shape. */
export function markLoadedWorldMigrationsCurrent(): void {
  const options = getWorldContext().options;
  for (const migration of Object.values(ECONOMY_LOADED_WORLD_MIGRATIONS) as LoadedWorldMigration[])
    markRepairAtVersion(options, migration.id, migration.version);
}
