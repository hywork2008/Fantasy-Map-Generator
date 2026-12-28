import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getCoastalHabitatCode, getNearshoreHabitatCode } from "@/data/coastalHabitatCatalog";
import {
  clearEconomyContext,
  getGoodCellColumn,
  getGoods,
  getMarkets,
  initEconomyContext,
  setGoodCellColumn,
  setGoods,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { BiomesData, ExtensionAPI, Grid, PackedGraph } from "@/extensions/hostTypes";
import { hasViableFoodProcessingMargin } from "./foodProcessingEconomics";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import {
  GOODS_DATA,
  GoodsModule,
  getCellFreshFoodHouseholdDemand,
  getFreshFoodProfile,
  isGoodEnabled,
  LEGACY_DYES_DISTRIBUTION,
  migrateAlloySteelGoods,
  migrateBarillaGood,
  migrateBeeswaxByproduct,
  migrateCastileSoapGood,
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
  migrateInkBarrel,
  migrateLeatherByproduct,
  migrateLegacyOreIngotGoods,
  migrateLinen1300Values,
  migrateLinenBale,
  migrateLinenGarmentGoods,
  migrateLiveAnimalTags,
  migrateLiveCatsGood,
  migrateLiveDogsGood,
  migrateLivestockFeedDemand,
  migrateMeadGood,
  migrateMedievalArmourGoods,
  migrateMercuryChainGoods,
  migrateNaturalGasChainGoods,
  migrateOliveSoapRecipe,
  migrateOrdinaryWoolGoods,
  migratePerennialFruitGoods,
  migratePetroleumChainGoods,
  migratePewterGood,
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
  migrateWoolClothYield,
  SMELTED_METAL_REPRICING,
  WEIGHT_REPRICING
} from "./goods-generator";
import { getDefaultGoodsUnitFlavor } from "./goodsUnitFlavor";
import {
  MEDIEVAL_ARMOUR_PIECES,
  medievalArmourPieceKg,
  medievalArmourRecipes,
  spFromPence
} from "./medievalArmourContracts";
import {
  CLOTH_LOTS_PER_FUR_GARMENT,
  CLOTH_LOTS_PER_GARMENT,
  COTTON_LOTS_PER_CLOTH,
  DYE_BAGS_PER_FINE_WOOL_CLOTH,
  DYE_BAGS_PER_WOOL_CLOTH,
  HEMP_LOTS_PER_CLOTH,
  KERMES_BAGS_PER_SCARLET_CLOTH,
  LEGACY_CLOTH_LOTS_PER_FUR_GARMENT,
  LEGACY_CLOTH_LOTS_PER_GARMENT,
  WOOL_LOTS_PER_CLOTH
} from "./textileRecipeContracts";
import {
  ASH_LOTS_PER_WOOD_LOT,
  CHARCOAL_WOOD_PER_LOT,
  LEGACY_WOOD_RECIPES,
  LIQUOR_WOOD_PER_LOT
} from "./woodRecipeContracts";

describe("physical fresh-food population basis", () => {
  const milk = { name: "Milk" };
  it("keeps the same milk quantity for the same real residents at different map scales", () => {
    const quantity = getCellFreshFoodHouseholdDemand(milk, 1, 1000);
    expect(quantity).toBeCloseTo(20 / 12);
    expect(getCellFreshFoodHouseholdDemand(milk, 1000, 1)).toBeCloseTo(quantity);
    expect(getCellFreshFoodHouseholdDemand(milk, 10, 100)).toBeCloseTo(quantity);
    expect(getCellFreshFoodHouseholdDemand(milk, 0, 1000)).toBe(0);
  });
  it("resolves standard legacy milk without mutating saved/custom catalogue data", () => {
    const standard = {
      name: "Milk",
      freshFood: { householdDemandPerPopulationMonth: 20 / 12, preservationLaborPerUnit: 0.08 }
    };
    const before = structuredClone(standard);
    expect(getFreshFoodProfile(standard)?.householdDemandReferencePeoplePerPoint).toBe(1000);
    expect(getCellFreshFoodHouseholdDemand(standard, 1000, 1)).toBeCloseTo(20 / 12);
    expect(standard).toEqual(before);
    const custom = { ...standard, freshFood: { ...standard.freshFood, householdDemandPerPopulationMonth: 0.7 } };
    expect(getCellFreshFoodHouseholdDemand(custom, 2, 1)).toBeCloseTo(1.4);
    expect(getCellFreshFoodHouseholdDemand({ name: "Fish" }, 2, 1)).toBe(0.5);
  });
  it("supports an explicit population reference and rejects an invalid one", () => {
    const custom = {
      name: "Milk",
      freshFood: {
        householdDemandPerPopulationMonth: 1,
        householdDemandReferencePeoplePerPoint: 500,
        preservationLaborPerUnit: 0.08
      }
    };
    expect(getCellFreshFoodHouseholdDemand(custom, 1, 1000)).toBe(2);
    custom.freshFood.householdDemandReferencePeoplePerPoint = 0;
    expect(() => getCellFreshFoodHouseholdDemand(custom, 1, 1000)).toThrow();
  });
});

describe("GoodsModule", () => {
  let goodsModule: GoodsModule;

  afterEach(() => {
    clearEconomyContext();
  });

  it("migrates only legacy Fodder demand and preserves custom contracts", () => {
    const fodder = {
      ...GOODS_DATA.find(good => good.name === "Fodder")!,
      i: 1,
      demandCoverage: { utilities: 0.7, military: 0.3 }
    };
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setGoods([fodder]);
    const before = structuredClone(fodder);
    expect(migrateLivestockFeedDemand()).toBe(true);
    expect(fodder).toEqual({ ...before, demandCoverage: {} });
    expect(migrateLivestockFeedDemand()).toBe(false);
    fodder.demandCoverage = { utilities: 0.4, military: 0.6 };
    expect(migrateLivestockFeedDemand()).toBe(false);
    expect(fodder.demandCoverage).toEqual({ utilities: 0.4, military: 0.6 });
  });

  beforeEach(async () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.grid = { cells: { temp: [20, 20, 20, 20] } } as unknown as Grid;
    worldContext.options = { gunpowderEraEnabled: true } as typeof worldContext.options;
    worldContext.biomesData = {
      habitability: Array(20).fill(50),
      i: [],
      name: [],
      color: [],
      biomesMatrix: [],
      iconsDensity: [],
      icons: [],
      cost: []
    } as unknown as BiomesData;
    worldContext.pack = {
      cells: {
        i: [0, 1, 2, 3],
        biomeCode: Uint8Array.from([0, 0, 0, 0]),
        h: Uint8Array.from([20, 20, 20, 20]),
        t: Uint16Array.from([1, 1, 1, 1]),
        r: Uint16Array.from([0, 0, 0, 0]),
        g: Uint16Array.from([0, 0, 0, 0]),
        f: Uint16Array.from([0, 0, 0, 0]),
        good: Uint16Array.from([1, 2, 1, 2])
      },
      features: [{ type: "land" }],
      goods: [
        {
          i: 1,
          name: "Custom A",
          tags: [],
          value: 1,
          unit: "unit",
          icon: "icon-a",
          color: "#ffffff",
          chance: 100,
          distribution: "true"
        },
        {
          i: 2,
          name: "Custom B",
          tags: [],
          value: 1,
          unit: "unit",
          icon: "icon-b",
          color: "#000000",
          chance: 100,
          distribution: "true"
        }
      ]
    } as unknown as PackedGraph;

    goodsModule = new GoodsModule();
  });

  it("appends spelt and chestnuts to saved catalogues without changing existing ids", () => {
    setGoods([{ i: 77, name: "Custom grain", tags: ["food"], value: 1, unit: "wain", icon: "", color: "" }]);
    expect(migrateStapleCropGoods()).toBe(true);
    expect(migratePerennialFruitGoods()).toBe(true);
    const goods = getGoods();
    expect(goods.find(g => g.name === "Custom grain")?.i).toBe(77);
    expect(goods.find(g => g.name === "Spelt")).toMatchObject({
      i: expect.any(Number),
      crop: { kind: "cereal" },
      tags: expect.arrayContaining(["stapleCrop"])
    });
    expect(goods.find(g => g.name === "Chestnuts")).toMatchObject({
      perennialCrop: { kind: "orchard" },
      tags: expect.arrayContaining(["food", "nuts"])
    });
    expect(goods.find(g => g.name === "Chestnuts")?.tags).not.toContain("freshFood");
    expect(new Set(goods.map(g => g.i)).size).toBe(goods.length);
    expect(migrateStapleCropGoods()).toBe(false);
    expect(migratePerennialFruitGoods()).toBe(false);
  });

  it("ships the overseas crop goods with their physical crop profiles", () => {
    const maize = GOODS_DATA.find(good => good.name === "Maize");
    const rice = GOODS_DATA.find(good => good.name === "Rice");
    const soybeans = GOODS_DATA.find(good => good.name === "Soybeans");
    const cocoa = GOODS_DATA.find(good => good.name === "Cocoa");
    const coffee = GOODS_DATA.find(good => good.name === "Coffee");
    const rubber = GOODS_DATA.find(good => good.name === "Rubber");

    expect(maize?.crop?.kind).toBe("cereal");
    expect(rice?.crop?.kind).toBe("cereal");
    expect(soybeans?.crop?.kind).toBe("legume");
    expect(cocoa?.perennialCrop?.kind).toBe("orchard");
    expect(coffee?.perennialCrop?.kind).toBe("orchard");
    expect(rubber).toMatchObject({ tags: expect.arrayContaining(["industrial", "perennialCrop"]) });
  });

  it("defines mine and smelter goods for stainless-steel alloying inputs", () => {
    for (const metal of ["Chromium", "Nickel", "Molybdenum", "Silicon"]) {
      expect(GOODS_DATA.find(good => good.name === `${metal} Ore`)).toMatchObject({
        tags: expect.arrayContaining(["ore"])
      });
      expect(GOODS_DATA.find(good => good.name === `${metal} Ingot`)).toMatchObject({
        tags: expect.arrayContaining(["ingot"])
      });
    }
  });

  it("defines demand-driven Stainless Steel from the mined alloying ingots", () => {
    const stainlessSteel = GOODS_DATA.find(good => good.name === "Stainless Steel");

    expect(stainlessSteel).toMatchObject({
      requiredTechnology: "modernSteelmaking",
      demandCoverage: { construction: 0.012, utilities: 0.018 }
    });
    expect(stainlessSteel?.recipes).toEqual([
      {
        Steel: 1,
        "Chromium Ingot": 0.18,
        "Nickel Ingot": 0.08,
        "Molybdenum Ingot": 0.02,
        "Silicon Ingot": 0.02
      }
    ]);
  });

  it("connects formerly stranded industrial goods to technology-gated recipe consumers", () => {
    const byName = new Map(GOODS_DATA.map(good => [good.name, good]));
    expect(byName.get("Precision Instruments")).toMatchObject({ requiredTechnology: "precisionInstrumentMaking" });
    expect(byName.get("Synthetic Dye")?.recipes?.[0]).toMatchObject({ "Coal Tar": 1 });
    expect(byName.get("Light Alloy Parts")?.recipes?.[0]).toMatchObject({ Aluminum: 1 });
    expect(byName.get("Synthetic Resin")?.recipes?.[0]).toMatchObject({ Kerosene: 0.6 });
    expect(byName.get("Saltpeter")?.recipeTechnologies).toEqual(["saltpeterProduction"]);
  });

  it("keeps the current catalogue when rerolling placement", () => {
    goodsModule.generate({ randomSeed: 123 });

    expect(getGoods()).toHaveLength(2);
    expect(getGoods()[0].name).toBe("Custom A");
    expect(getGoods()[1].name).toBe("Custom B");
  });

  it("restores the default catalogue when requested explicitly", () => {
    goodsModule.restoreDefaults();

    expect(getGoods().some(good => good.name === "Wood")).toBe(true);
    expect(getGoods()[0].name).not.toBe("Custom A");
  });

  it("restores default goods with trade cargo profiles", () => {
    goodsModule.restoreDefaults();

    expect(getGoods().every(good => good.trade)).toBe(true);
    expect(getGoods().find(good => good.name === "Gold Ore")?.trade?.distancePremium).toBe(0);
    expect(getGoods().find(good => good.name === "Gold Ingot")?.trade?.distancePremium).toBe(3);
    expect(getGoods().find(good => good.name === "Fish")?.trade?.timeValueTrend).toBe(-2);
  });

  it("keeps default manufacturing viable, including Tar's cheap-resin fallback", () => {
    // Regression guard for the Preserved food / Jewelry bug class (docs/simulation/salt-logistics.md
    // value audit, 2026-08-12): a recipe whose ingredient cost merely ties its output's value (rather
    // than staying strictly below it) is not "break-even and fine" — production-generator.ts's
    // hasViableFoodProcessingMargin() rejects it outright (via buildImmediateManufactureCandidate()'s
    // `if (!hasViableFoodProcessingMargin(...)) return null;` guard), so that recipe alternative is
    // mathematically dead and can never actually be selected, no matter how much of its ingredients a
    // market holds. The previous version of this test used `toBeLessThanOrEqual`, which let an exact
    // tie (e.g. Shellfish(2) + Salt(3) = 5 == Preserved food's old value of 5) pass silently. Reusing
    // the real gate here — instead of a hand-rolled `<`/`<=` comparison — keeps this test honest if
    // that gate's rule (e.g. the FOOD_PROCESSING_GOODS 10% margin allowance) ever changes.
    //
    // salesTaxRate is fixed at 0, the most lenient case a live burg can ever see: a state's sales tax
    // only makes a marginal recipe *harder* to clear, never easier, so a recipe that fails here is
    // guaranteed dead in every real game state regardless of tax policy.
    goodsModule.restoreDefaults();
    const goodsById = new Map(getGoods().map(good => [good.i, good]));

    for (const good of getGoods()) {
      for (const recipe of good.recipes ?? []) {
        const ingredientCost = Object.entries(recipe).reduce((sum, [goodId, amount]) => {
          const ingredient = goodsById.get(Number(goodId));
          if (!ingredient) throw new Error(`Unknown ingredient ${goodId} in ${good.name}`);
          return sum + ingredient.value * amount;
        }, 0);
        const recipeLabel = Object.entries(recipe)
          .map(([goodId, amount]) => `${goodsById.get(Number(goodId))?.name ?? goodId}:${amount}`)
          .join(", ");

        // The physical resin route costs more than Tar at baseline prices; it is a fallback
        // for locally cheap resin, rather than a reason to create 45 kg of material for free.
        // Cloth from wool is the same: Wool Cloth is the wool route, and Cloth takes wool only where
        // it sells well under its value (docs/plan/wool-chain-prices-1300.md §4). So are the bronze routes
        // of Tools, Cauldrons and Sculptures, since copper is priced over its 1300 charcoal
        // (docs/plan/charcoal-value-1300.md Decision 17A): iron and marble are their routes. Sails' primary
        // route is Cloth (0.08); Linen is an alternative only where linen sells well under its value.
        const fallback = (name: string, input: string) =>
          good.name === name && Object.keys(recipe).some(id => goodsById.get(+id)?.name === input);
        if (
          fallback("Tar", "Resin") ||
          fallback("Cloth", "Wool") ||
          fallback("Sails", "Linen") ||
          fallback("Tools", "Bronze") ||
          fallback("Cauldrons", "Bronze") ||
          fallback("Sculptures", "Bronze")
        ) {
          expect(hasViableFoodProcessingMargin(good.name, good.value, ingredientCost * 0.5, 0)).toBe(true);
          continue;
        }
        expect(
          hasViableFoodProcessingMargin(good.name, good.value, ingredientCost, 0),
          `${good.name} recipe { ${recipeLabel} } costs ${ingredientCost} against a value of ${good.value} — no viable production margin`
        ).toBe(true);
      }
    }
  });

  it("keeps common clothing on ordinary fibres and reserves silk for luxury goods", () => {
    goodsModule.restoreDefaults();
    const byName = new Map(getGoods().map(good => [good.name, good]));
    const cloth = byName.get("Cloth");
    const garments = byName.get("Garments");
    const silk = byName.get("Silk");
    const linen = byName.get("Linen");
    const furs = byName.get("Furs");
    if (!cloth || !garments || !silk || !linen || !furs) throw new Error("Missing default textile goods");

    expect(cloth).toMatchObject({ value: 98, unit: "wardrobe bolt", recipes: expect.any(Array) });
    expect(cloth.recipes).toEqual([
      { [byName.get("Wool")!.i]: WOOL_LOTS_PER_CLOTH },
      { [byName.get("Hemp")!.i]: HEMP_LOTS_PER_CLOTH },
      { [byName.get("Cotton")!.i]: COTTON_LOTS_PER_CLOTH },
      { [byName.get("Wool")!.i]: WOOL_LOTS_PER_CLOTH, [byName.get("Synthetic Dye")!.i]: 0.1 }
    ]);
    expect(garments.recipes).toEqual([
      { [cloth.i]: CLOTH_LOTS_PER_GARMENT },
      { [cloth.i]: CLOTH_LOTS_PER_FUR_GARMENT, [furs.i]: 1 },
      { [cloth.i]: CLOTH_LOTS_PER_GARMENT, [byName.get("Synthetic Dye")!.i]: 0.15 }
    ]);
    expect(garments).toMatchObject({ value: 70, unit: "wardrobe lot", demandCoverage: { clothing: 1 } });
    expect(cloth.recipes?.some(recipe => Object.hasOwn(recipe, silk.i))).toBe(false);
  });

  it("keeps every cloth route within material input and separates fine wool from ordinary wardrobe demand", () => {
    for (const name of [
      "Cloth",
      "Garments",
      "Linen",
      "Linen Garments",
      "Wool Blankets",
      "Wool Cloth",
      "Wool Garments",
      "Fine Wool Cloth",
      "Fine Wool Garments"
    ]) {
      const good = GOODS_DATA.find(good => good.name === name)!;
      for (const recipe of good.recipes!) {
        const inputKg = Object.entries(recipe).reduce(
          (total, [input, units]) => total + GOOD_MEASURES[input].kg * units,
          0
        );
        expect(inputKg, name).toBeGreaterThanOrEqual(GOOD_MEASURES[name].kg);
      }
    }
    const ordinary = GOODS_DATA.find(good => good.name === "Garments")!;
    const fine = GOODS_DATA.find(good => good.name === "Fine Wool Garments")!;
    expect(fine.demandCoverage?.clothing).toBeUndefined();
    expect(fine.demandCoverage?.luxury).toBeGreaterThan(0);
    expect(fine.value / GOOD_MEASURES[fine.name].kg).toBeGreaterThan(ordinary.value / GOOD_MEASURES[ordinary.name].kg);
  });

  it("migrates legacy Cloth by saved ids once, without changing custom recipes or stocks", () => {
    goodsModule.restoreDefaults();
    const saved = getGoods().filter(good => !good.name.startsWith("Fine Wool"));
    // Deliberately invalidate all default ids.
    const idMap = new Map(saved.map(good => [good.i, good.i + 1000]));
    for (const good of saved) {
      good.i = idMap.get(good.i)!;
      if (good.recipes)
        good.recipes = good.recipes.map(recipe =>
          Object.fromEntries(Object.entries(recipe).map(([id, amount]) => [idMap.get(+id)!, amount]))
        );
    }
    setGoods(saved);
    const byName = new Map(saved.map(good => [good.name, good]));
    const cloth = byName.get("Cloth")!;
    cloth.value = 101;
    cloth.recipes = ["Wool", "Hemp", "Cotton"].map(name => ({ [byName.get(name)!.i]: 6 }));
    cloth.recipes.push({ [byName.get("Wool")!.i]: 6, [byName.get("Synthetic Dye")!.i]: 0.1 });
    setMarkets([{ i: 1, goods: { [cloth.i]: { stock: 7, price: 103 } } }] as never);
    expect(migrateTextileQualityGoods()).toBe(true);
    expect(cloth.recipes[1][byName.get("Hemp")!.i]).toBeCloseTo(HEMP_LOTS_PER_CLOTH);
    const fine = saved.find(good => good.name === "Fine Wool Cloth")!;
    expect(fine.recipes).toEqual(
      ["Woad", "Madder"].map(dye => ({
        [byName.get("Wool")!.i]: 0.3,
        [byName.get(dye)!.i]: DYE_BAGS_PER_FINE_WOOL_CLOTH
      }))
    );
    expect(saved.find(good => good.name === "Fine Wool Garments")!.recipes).toEqual([{ [fine.i]: 1 }]);
    expect(cloth.value).toBe(101);
    expect(getMarkets()[0].goods[cloth.i]).toEqual({ stock: 7, price: 103 });
    expect(migrateTextileQualityGoods()).toBe(false);
    cloth.recipes = [{ [byName.get("Hemp")!.i]: 2 }];
    expect(migrateTextileQualityGoods()).toBe(false);
    expect(cloth.recipes).toEqual([{ [byName.get("Hemp")!.i]: 2 }]);
  });

  it("moves only default wool cloth recipes to four lots of wool", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods();
    const wool = goods.find(good => good.name === "Wool")!;
    const cloth = goods.find(good => good.name === "Cloth")!;
    const woolCloth = goods.find(good => good.name === "Wool Cloth")!;
    cloth.recipes = [{ [wool.i]: 6 }, { [wool.i]: 5 }];
    woolCloth.recipes = [{ [wool.i]: 6 }];
    expect(migrateWoolClothYield()).toBe(true);
    expect(cloth.recipes).toEqual([{ [wool.i]: WOOL_LOTS_PER_CLOTH }, { [wool.i]: 5 }]);
    expect(woolCloth.recipes).toEqual([{ [wool.i]: WOOL_LOTS_PER_CLOTH }]);
    expect(migrateWoolClothYield()).toBe(false);
  });

  it("raises only the values still at their pre-1300-wage default", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods();
    const sails = goods.find(good => good.name === "Sails")!;
    const garments = goods.find(good => good.name === "Garments")!;
    sails.value = 18;
    garments.value = 140;
    expect(migrateWage1300Values()).toBe(true);
    expect(sails.value).toBe(50);
    expect(garments.value).toBe(140);
    expect(migrateWage1300Values()).toBe(false);
  });

  it("carries a pre-1300-wage wool garment value on to the c.1300 wool price, keeping edited values", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods();
    const garments = goods.find(good => good.name === "Wool Garments")!;
    const wool = goods.find(good => good.name === "Wool")!;
    garments.value = 130;
    wool.value = 20;
    migrateWage1300Values();
    expect(migrateWool1300Values()).toBe(true);
    expect(garments.value).toBe(315);
    expect(wool.value).toBe(20);
    expect(migrateWool1300Values()).toBe(false);
  });

  it("moves only the 4 kg wardrobe's default cloth and values to the 1.6 kg wardrobe", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods();
    const byName = new Map(goods.map(good => [good.name, good]));
    const cloth = byName.get("Cloth")!;
    const woolCloth = byName.get("Wool Cloth")!;
    const garments = byName.get("Garments")!;
    const woolGarments = byName.get("Wool Garments")!;
    const furs = byName.get("Furs")!;
    garments.recipes = [
      { [cloth.i]: LEGACY_CLOTH_LOTS_PER_GARMENT },
      { [cloth.i]: LEGACY_CLOTH_LOTS_PER_FUR_GARMENT, [furs.i]: 1 },
      { [cloth.i]: 2 }
    ];
    garments.value = 180;
    woolGarments.recipes = [{ [woolCloth.i]: LEGACY_CLOTH_LOTS_PER_GARMENT }];
    woolGarments.value = 300;
    expect(migrateWardrobeWeight()).toBe(true);
    expect(garments.recipes).toEqual([
      { [cloth.i]: CLOTH_LOTS_PER_GARMENT },
      { [cloth.i]: CLOTH_LOTS_PER_FUR_GARMENT, [furs.i]: 1 },
      { [cloth.i]: 2 }
    ]);
    expect(garments.value).toBe(103);
    expect(woolGarments.recipes).toEqual([{ [woolCloth.i]: CLOTH_LOTS_PER_GARMENT }]);
    expect(woolGarments.value).toBe(300);
    expect(migrateWardrobeWeight()).toBe(false);
  });

  it("moves only the values still at their former default to materials and today's labour at 0.85", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods();
    const woolCloth = goods.find(good => good.name === "Wool Cloth")!;
    const garments = goods.find(good => good.name === "Garments")!;
    woolCloth.value = 215;
    garments.value = 120;
    expect(migrateCostShareValues()).toBe(true);
    expect(woolCloth.value).toBe(297);
    expect(garments.value).toBe(120);
    expect(migrateCostShareValues()).toBe(false);
  });

  it("moves only former Linen defaults and Aketon's former linen recipe to c.1300 levels once", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods();
    const linen = goods.find(good => good.name === "Linen")!;
    const linenGarments = goods.find(good => good.name === "Linen Garments")!;
    const aketon = goods.find(good => good.name === "Aketon")!;
    const cloth = goods.find(good => good.name === "Cloth")!;
    const cotton = goods.find(good => good.name === "Cotton")!;
    linen.value = 8;
    linenGarments.value = 123;
    aketon.recipes = [{ [linen.i]: 0.0075, [cotton.i]: 0.003 }];
    expect(migrateLinen1300Values()).toBe(true);
    expect(linen.value).toBe(18);
    expect(linenGarments.value).toBe(264);
    expect(aketon.recipes).toEqual([{ [cloth.i]: 0.000375, [cotton.i]: 0.003 }]);
    expect(migrateLinen1300Values()).toBe(false);

    linen.value = 11;
    linenGarments.value = 150;
    aketon.recipes = [{ [linen.i]: 0.01, [cotton.i]: 0.003 }];
    expect(migrateLinen1300Values()).toBe(false);
    expect(linen.value).toBe(11);
    expect(linenGarments.value).toBe(150);
    expect(aketon.recipes).toEqual([{ [linen.i]: 0.01, [cotton.i]: 0.003 }]);
  });

  it("appends ordinary wool goods by saved ids without rewriting existing stocks or custom goods", () => {
    goodsModule.restoreDefaults();
    const saved = getGoods().filter(good => !["Wool Cloth", "Wool Garments"].includes(good.name));
    const wool = saved.find(good => good.name === "Wool")!;
    wool.i = 3000;
    setGoods(saved);
    setMarkets([{ i: 1, goods: { 3000: { stock: 7, price: 9 } } }] as never);
    expect(migrateOrdinaryWoolGoods()).toBe(true);
    const cloth = saved.find(good => good.name === "Wool Cloth")!;
    const garments = saved.find(good => good.name === "Wool Garments")!;
    expect(cloth.recipes).toEqual(
      ["Woad", "Madder"].map(dye => ({
        3000: WOOL_LOTS_PER_CLOTH,
        [saved.find(good => good.name === dye)!.i]: DYE_BAGS_PER_WOOL_CLOTH
      }))
    );
    expect(garments.recipes).toEqual([{ [cloth.i]: CLOTH_LOTS_PER_GARMENT }]);
    expect(cloth.i).toBeGreaterThan(3000);
    expect(garments.i).toBeGreaterThan(cloth.i);
    expect(getMarkets()[0].goods[3000]).toEqual({ stock: 7, price: 9 });
    garments.value = 500;
    garments.recipes = [{ 3000: 1 }];
    expect(migrateOrdinaryWoolGoods()).toBe(false);
    expect(garments.value).toBe(500);
    expect(garments.recipes).toEqual([{ 3000: 1 }]);
  });

  it("adds ancient-available bedding by saved fabric id once without resetting custom prices or stocks", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods().filter(good => good.name !== "Wool Blankets");
    const cloth = goods.find(good => good.name === "Wool Cloth")!;
    cloth.i = 3000;
    setGoods(goods);
    setMarkets([{ i: 1, goods: { 3000: { stock: 7, price: 101 } } }] as never);
    expect(migrateWoolBlanketGoods()).toBe(true);
    const blanket = goods.find(good => good.name === "Wool Blankets")!;
    expect(blanket.i).toBeGreaterThan(3000);
    expect(blanket.requiredTechnology).toBeUndefined();
    expect(blanket.demandCoverage).toEqual({});
    expect(blanket.recipes).toEqual([{ 3000: 250 / 0.95 / 4000 }]);
    expect(getMarkets()[0].goods[3000]).toEqual({ stock: 7, price: 101 });
    blanket.value = 10;
    blanket.recipes = [{ 3000: 1 }];
    expect(migrateWoolBlanketGoods()).toBe(false);
    expect(blanket.value).toBe(10);
    expect(blanket.recipes).toEqual([{ 3000: 1 }]);
  });

  it("prices one medieval piece from the penny scale and sizes its bar from the finished weight", () => {
    for (const piece of MEDIEVAL_ARMOUR_PIECES) {
      const good = GOODS_DATA.find(entry => entry.name === piece.name);
      if (!good?.recipes) throw new Error(`Missing ${piece.name}`);
      expect(good.value, piece.name).toBe(spFromPence(piece.pence));
      expect(good.unit).toBe("piece");
      expect(good.demandCoverage).toEqual({});
      expect(good.recipes).toEqual(medievalArmourRecipes(piece));
      expect(GOOD_MEASURES[piece.name].kg).toBeCloseTo(medievalArmourPieceKg(piece), 6);
      for (const recipe of good.recipes) {
        const inputKg = Object.entries(recipe).reduce(
          (total, [input, units]) => total + GOOD_MEASURES[input].kg * units,
          0
        );
        expect(inputKg, piece.name).toBeGreaterThanOrEqual(GOOD_MEASURES[piece.name].kg);
        const ingredientCost = Object.entries(recipe).reduce((total, [input, units]) => {
          const ingredient = GOODS_DATA.find(entry => entry.name === input);
          if (!ingredient) throw new Error(`Missing ingredient ${input}`);
          return total + ingredient.value * units;
        }, 0);
        expect(good.value, piece.name).toBeGreaterThan(ingredientCost);
      }
    }
  });

  it("appends medieval pieces onto a saved catalogue under that save's ingredient ids", () => {
    goodsModule.restoreDefaults();
    const saved = getGoods().filter(good => !MEDIEVAL_ARMOUR_PIECES.some(piece => piece.name === good.name));
    const iron = saved.find(good => good.name === "Iron Ingot");
    if (!iron) throw new Error("Missing Iron Ingot");
    iron.i = 9000;
    setGoods(saved);
    setMarkets([{ i: 1, goods: { 9000: { stock: 3, price: 8 } } }] as never);
    expect(migrateMedievalArmourGoods()).toBe(true);
    const sword = saved.find(good => good.name === "Sword");
    if (!sword?.recipes?.[0]) throw new Error("Missing Sword");
    expect(sword.i).toBeGreaterThan(9000);
    expect(sword.recipes[0][9000]).toBeGreaterThan(0);
    expect(getMarkets()[0].goods[9000]).toEqual({ stock: 3, price: 8 });
    sword.value = 9;
    expect(migrateMedievalArmourGoods()).toBe(false);
    expect(sword.value).toBe(9);
  });

  it("splits only unchanged legacy linen wardrobes and resolves the saved material ids", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods().filter(good => good.name !== "Linen Garments");
    setGoods(goods);
    const byName = new Map(goods.map(good => [good.name, good]));
    const garments = byName.get("Garments")!;
    const cloth = byName.get("Cloth")!;
    const linen = byName.get("Linen")!;
    linen.i = 3000;
    garments.value = 131;
    garments.recipes = [
      { [cloth.i]: 1 },
      { [linen.i]: 12 },
      { [cloth.i]: 0.5, [byName.get("Furs")!.i]: 1 },
      { [cloth.i]: 1, [byName.get("Synthetic Dye")!.i]: 0.15 }
    ];
    setMarkets([{ i: 1, goods: { [garments.i]: { stock: 3, price: 133 } } }] as never);
    expect(migrateLinenGarmentGoods()).toBe(true);
    expect(garments.recipes).not.toContainEqual({ [linen.i]: 12 });
    expect(goods.find(good => good.name === "Linen Garments")!.recipes).toEqual([{ [linen.i]: 12 }]);
    expect(garments.value).toBe(131);
    expect(getMarkets()[0].goods[garments.i]).toEqual({ stock: 3, price: 133 });
    expect(migrateLinenGarmentGoods()).toBe(false);
    garments.recipes = [{ [linen.i]: 7 }];
    expect(migrateLinenGarmentGoods()).toBe(false);
    expect(garments.recipes).toEqual([{ [linen.i]: 7 }]);
  });

  it("defines display-only batch and tavern references without changing Goods", () => {
    expect(getDefaultGoodsUnitFlavor("Boots")).toEqual({ itemsPerUnit: 20, itemNoun: "pairs" });
    expect(getDefaultGoodsUnitFlavor("Bread")).toEqual({ itemsPerUnit: 20, itemNoun: "loaves" });
    expect(getDefaultGoodsUnitFlavor("Wine")).toEqual({ retailReference: { label: "cup", copperPrice: 1 } });
    expect(getDefaultGoodsUnitFlavor("Custom good")).toBeUndefined();
  });

  it("includes lead and gunpowder-era sulfur in the default mineral supply chain", () => {
    goodsModule.restoreDefaults();

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const leadOre = byName.get("Lead Ore");
    const leadIngot = byName.get("Lead Ingot");
    const sulfur = byName.get("Sulfur");
    const gunpowder = byName.get("Gunpowder");
    const bullets = byName.get("Bullets");
    const muskets = byName.get("Muskets");
    const artillery = byName.get("Artillery");

    expect(leadOre?.tags).toEqual(expect.arrayContaining(["ore", "mineral"]));
    expect(leadOre?.trade?.distancePremium).toBeLessThan(leadIngot!.trade!.distancePremium);
    expect(leadIngot?.tags).toEqual(expect.arrayContaining(["ingot", "metal"]));
    expect(sulfur?.tags).toEqual(expect.arrayContaining(["mineral", "military"]));
    expect(sulfur?.trade).toBeDefined();
    expect(gunpowder?.recipes).toContainEqual(
      expect.objectContaining({
        // 75 / 10 / 15 by weight of a 108 kg barrel: tonnes of Saltpeter and Sulfur, 50 kg sacks of Charcoal.
        [byName.get("Saltpeter")!.i]: expect.closeTo(0.081, 6),
        [sulfur!.i]: expect.closeTo(0.0108, 6),
        [byName.get("Charcoal")!.i]: expect.closeTo(0.324, 6)
      })
    );
    expect(gunpowder?.demandCoverage).toEqual({});
    expect(bullets?.demandCoverage).toEqual({ hunting: 0.4 });
    expect(muskets?.demandCoverage).toEqual({});
    expect(artillery?.demandCoverage).toEqual({});
  });

  it("prices the gunpowder-chain goods higher in earlier, less mature historicalPeriods", () => {
    worldContext.options = { gunpowderEraEnabled: true } as typeof worldContext.options;
    goodsModule.restoreDefaults();
    const baseline = new Map(getGoods().map(good => [good.name, good.value]));

    worldContext.options = {
      gunpowderEraEnabled: true,
      historicalPeriod: "earlyMedieval"
    } as typeof worldContext.options;
    goodsModule.restoreDefaults();
    const earlyMedieval = new Map(getGoods().map(good => [good.name, good.value]));

    // GUNPOWDER_ERA_GOODS (Muskets, Artillery, Gunpowder, Bullets, Sulfur) cost more as an
    // immature, hand-forged technology in an earlier period than at the Age of Exploration
    // baseline GOODS_DATA is calibrated for.
    for (const name of ["Muskets", "Artillery", "Gunpowder", "Bullets", "Sulfur"]) {
      expect(earlyMedieval.get(name)).toBeGreaterThan(baseline.get(name)!);
    }
    expect(earlyMedieval.get("Muskets")).toBeCloseTo(baseline.get("Muskets")! * 2.2, 2);

    // Goods outside the gunpowder chain — including Saltpeter, which isn't in
    // GUNPOWDER_ERA_GOODS — are unaffected by historicalPeriod.
    expect(earlyMedieval.get("Arms")).toBe(baseline.get("Arms"));
    expect(earlyMedieval.get("Saltpeter")).toBe(baseline.get("Saltpeter"));
    expect(earlyMedieval.get("Wood")).toBe(baseline.get("Wood"));
  });

  it("migrates legacy metal stock to Ore and appends zero-stock-ready Ingot definitions", () => {
    setGoods([
      { i: 2, name: "Iron", tags: ["ore"], value: 4, unit: "wagon", icon: "good-iron", color: "#5D686E" },
      {
        i: 4,
        name: "Tools",
        tags: ["construction"],
        value: 14,
        unit: "set",
        icon: "good-tools",
        color: "#808080",
        recipes: [{ 2: 0.5 }]
      }
    ]);

    expect(migrateLegacyOreIngotGoods()).toBe(true);

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const ore = byName.get("Iron Ore");
    const ingot = byName.get("Iron Ingot");
    expect(ore).toMatchObject({ i: 2, value: 2, tags: ["ore", "mineral"] });
    expect(ingot).toMatchObject({ value: 4, chance: 0, tags: ["ingot", "metal", "military"] });
    expect(byName.get("Tools")?.recipes).toEqual([{ [ingot!.i]: 0.5 }]);
    expect(migrateLegacyOreIngotGoods()).toBe(false);
  });

  // docs/plan/synthetic-ammonia-vertical-slice.md §3.2-3.3.
  it("appends Synthetic Ammonia (plant-only, no recipe) and Nitrogen Fertilizer (craft recipe consuming it) to an older catalogue", () => {
    setGoods([{ i: 2, name: "Iron", tags: ["ore"], value: 4, unit: "wagon", icon: "good-iron", color: "#5D686E" }]);

    expect(migrateSyntheticAmmoniaGoods()).toBe(true);

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const ammonia = byName.get("Synthetic Ammonia");
    const nitrogenFertilizer = byName.get("Nitrogen Fertilizer");
    expect(ammonia).toMatchObject({ requiredTechnology: "syntheticAmmonia", chance: 0 });
    expect(ammonia?.recipes).toBeUndefined();
    expect(nitrogenFertilizer).toMatchObject({ requiredTechnology: "syntheticAmmonia", chance: 0 });
    expect(nitrogenFertilizer?.recipes).toEqual([{ [ammonia!.i]: 0.7 }]);
    expect(migrateSyntheticAmmoniaGoods()).toBe(false);
  });

  // docs/plan/electric-power-and-telegraph.md §3.2, §3.13.
  it("appends Copper Wire, resolving its recipe ingredients against the migrated catalogue's ids", () => {
    setGoods([
      {
        i: 1,
        name: "Copper Ingot",
        tags: ["ingot", "metal"],
        value: 6,
        unit: "bar",
        icon: "good-copper",
        color: "#b87333"
      },
      { i: 2, name: "Glass", tags: ["industrial"], value: 5, unit: "crate", icon: "good-glass", color: "#cde" },
      {
        i: 3,
        name: "Machine Parts",
        tags: ["industrial", "tools"],
        value: 18,
        unit: "crate",
        icon: "good-unknown",
        color: "#6d7380"
      }
    ]);

    expect(migrateElectricalGoods()).toBe(true);

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const copperWire = byName.get("Copper Wire");
    expect(copperWire).toMatchObject({ requiredTechnology: "electricalExperiments", chance: 0, demandCoverage: {} });
    expect(copperWire?.recipes).toEqual([
      { 1: 1, 2: 0.2, 3: 0.1 } // Copper Ingot / Glass / Machine Parts, resolved to this catalogue's ids
    ]);
    expect(migrateElectricalGoods()).toBe(false);
  });

  // docs/plan/electrolytic-industry-vertical-slice.md §3.2-3.4, §3.8.
  it("appends Bauxite (mined, no recipe), Alumina (craft recipe), and Aluminum (plant-only, no recipe)", () => {
    setGoods([
      {
        i: 1,
        name: "Caustic Soda",
        tags: ["industrial", "mineral"],
        value: 13,
        unit: "barrel",
        icon: "good-unknown",
        color: "#eae6da"
      },
      { i: 2, name: "Coal", tags: ["mineral", "fuel"], value: 3, unit: "wain", icon: "good-coal", color: "#2b2b2b" }
    ]);

    expect(migrateElectrolyticIndustryGoods()).toBe(true);

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const bauxite = byName.get("Bauxite");
    const alumina = byName.get("Alumina");
    const aluminum = byName.get("Aluminum");
    expect(bauxite).toMatchObject({ chance: 0, demandCoverage: {} });
    expect(bauxite?.requiredTechnology).toBeUndefined();
    expect(bauxite?.recipes).toBeUndefined();
    expect(alumina).toMatchObject({ requiredTechnology: "industrialAlkali", chance: 0 });
    expect(alumina?.recipes).toEqual([
      { [bauxite!.i]: 1, 1: 0.3, 2: 0.2 } // Bauxite / Caustic Soda / Coal, resolved to this catalogue's ids
    ]);
    expect(aluminum).toMatchObject({ requiredTechnology: "electrolyticIndustry", chance: 0, demandCoverage: {} });
    expect(aluminum?.recipes).toBeUndefined();
    expect(migrateElectrolyticIndustryGoods()).toBe(false);
  });

  it("appends alloying inputs and Stainless Steel, resolving its recipe to live Good ids", () => {
    setGoods([{ i: 4, name: "Steel", tags: ["metal"], value: 14, unit: "bar", icon: "steel", color: "#7a8490" }]);

    expect(migrateAlloySteelGoods()).toBe(true);

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const stainlessSteel = byName.get("Stainless Steel");
    expect(stainlessSteel).toMatchObject({
      requiredTechnology: "modernSteelmaking",
      demandCoverage: { construction: 0.012, utilities: 0.018 }
    });
    expect(stainlessSteel?.recipes).toEqual([
      {
        [byName.get("Steel")!.i]: 1,
        [byName.get("Chromium Ingot")!.i]: 0.18,
        [byName.get("Nickel Ingot")!.i]: 0.08,
        [byName.get("Molybdenum Ingot")!.i]: 0.02,
        [byName.get("Silicon Ingot")!.i]: 0.02
      }
    ]);
    expect(migrateAlloySteelGoods()).toBe(false);
  });

  // docs/plan/cinnabar-mercury-vertical-slice.md §3.2-3.3, §3.8.
  it("appends Cinnabar (mined, no recipe) and Mercury (plant-only, no recipe)", () => {
    setGoods([
      { i: 1, name: "Coal", tags: ["mineral", "fuel"], value: 3, unit: "wain", icon: "good-coal", color: "#2b2b2b" }
    ]);

    expect(migrateMercuryChainGoods()).toBe(true);

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const cinnabar = byName.get("Cinnabar");
    const mercury = byName.get("Mercury");
    expect(cinnabar).toMatchObject({ chance: 0, demandCoverage: {} });
    expect(cinnabar?.requiredTechnology).toBeUndefined();
    expect(cinnabar?.recipes).toBeUndefined();
    expect(mercury).toMatchObject({
      requiredTechnology: "cinnabarRoastingAndMercuryRecovery",
      chance: 0,
      demandCoverage: {}
    });
    expect(mercury?.recipes).toBeUndefined();
    expect(migrateMercuryChainGoods()).toBe(false);
  });

  // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.2-3.3, §3.8.
  it("appends Crude Oil (mined, no recipe) and Kerosene/Lubricating Oil (plant-only, no recipe)", () => {
    setGoods([
      { i: 1, name: "Coal", tags: ["mineral", "fuel"], value: 3, unit: "wain", icon: "good-coal", color: "#2b2b2b" }
    ]);

    expect(migratePetroleumChainGoods()).toBe(true);

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const crudeOil = byName.get("Crude Oil");
    const kerosene = byName.get("Kerosene");
    const lubricatingOil = byName.get("Lubricating Oil");
    expect(crudeOil).toMatchObject({ chance: 0, demandCoverage: {} });
    expect(crudeOil?.requiredTechnology).toBeUndefined();
    expect(crudeOil?.recipes).toBeUndefined();
    expect(kerosene).toMatchObject({
      requiredTechnology: "oilRefiningAndFractionation",
      chance: 0,
      demandCoverage: {}
    });
    expect(kerosene?.recipes).toBeUndefined();
    expect(lubricatingOil).toMatchObject({
      requiredTechnology: "oilRefiningAndFractionation",
      chance: 0,
      demandCoverage: {}
    });
    expect(lubricatingOil?.recipes).toBeUndefined();
    expect(migratePetroleumChainGoods()).toBe(false);
  });

  // docs/plan/natural-gas-lng-power-generation.md §3.2-3.3, §3.12.
  it("appends Natural Gas (mined, no recipe) and LNG (plant-only, no recipe)", () => {
    setGoods([
      { i: 1, name: "Coal", tags: ["mineral", "fuel"], value: 3, unit: "wain", icon: "good-coal", color: "#2b2b2b" }
    ]);

    expect(migrateNaturalGasChainGoods()).toBe(true);

    const byName = new Map(getGoods().map(good => [good.name, good]));
    const naturalGas = byName.get("Natural Gas");
    const lng = byName.get("LNG");
    expect(naturalGas).toMatchObject({ chance: 0, demandCoverage: {} });
    expect(naturalGas?.requiredTechnology).toBeUndefined();
    expect(naturalGas?.recipes).toBeUndefined();
    expect(lng).toMatchObject({
      requiredTechnology: "naturalGasLiquefaction",
      chance: 0,
      demandCoverage: {}
    });
    expect(lng?.recipes).toBeUndefined();
    expect(migrateNaturalGasChainGoods()).toBe(false);
  });

  it("treats Coins as a minting service rather than a second metal-consuming commodity", () => {
    goodsModule.restoreDefaults();

    const coins = getGoods().find(good => good.name === "Coins");
    expect(coins?.tags).toEqual(expect.arrayContaining(["currency", "service"]));
    expect(coins?.recipes).toBeUndefined();
  });

  it("adds biome-extension goods while retaining tag-based forest production", () => {
    goodsModule.restoreDefaults();

    const byName = new Map(getGoods().map(good => [good.name, good]));
    for (const name of ["Peat", "Resin", "Medicinal herbs", "Shellfish", "Reeds", "Goats"]) {
      expect(byName.get(name)).toBeDefined();
      expect(byName.get(name)?.trade).toBeDefined();
    }

    for (const name of ["Wood", "Game", "Honey", "Hemp", "Furs"]) {
      expect(byName.get(name)?.biomeOutput).toBeUndefined();
      expect(byName.get(name)?.biomeOutputByTag).toBeDefined();
    }
  });

  it("defines Pumice as a rurally-gathered volcanic good and Obsidian/Sulfur as mine-operation-only (docs/plan/volcanic-biome-goods.md §3.2-3.3)", () => {
    goodsModule.restoreDefaults();

    const byName = new Map(getGoods().map(good => [good.name, good]));

    const pumice = byName.get("Pumice");
    expect(pumice).toMatchObject({
      tags: expect.arrayContaining(["mineral"]),
      chance: 0,
      biomeOutputByTag: { volcanic: expect.any(Number) }
    });

    for (const name of ["Obsidian", "Sulfur", "Volcanic Ash"]) {
      const good = byName.get(name);
      expect(good, name).toBeDefined();
      expect(good?.biomeOutput, name).toBeUndefined();
      expect(good?.biomeOutputByTag, name).toBeUndefined();
      expect(good?.chance, name).toBe(0);
    }
  });

  it("reserves chemistry and medicine goods with technology gates and no household demand", () => {
    goodsModule.restoreDefaults();
    const byName = new Map(getGoods().map(good => [good.name, good]));
    const lab = byName.get("Lab Glassware");
    const medicines = byName.get("Medicines");
    const acid = byName.get("Sulfuric Acid");
    const tar = byName.get("Coal Tar");
    expect(lab?.requiredTechnology).toBe("laboratoryGlassware");
    expect(medicines?.requiredTechnology).toBe("apothecaryCompounding");
    expect(acid?.requiredTechnology).toBe("industrialSulfuricAcid");
    expect(tar?.requiredTechnology).toBe("chemicalIndustryFoundation");
    expect(lab?.demandCoverage).toEqual({});
    expect(medicines?.demandCoverage).toEqual({});
    const labTemplate = GOODS_DATA.find(good => good.name === "Lab Glassware");
    expect(labTemplate?.recipes?.some(recipe => recipe.Glass && recipe.Tools && !recipe.Pumice)).toBe(true);
    const acidTemplate = GOODS_DATA.find(good => good.name === "Sulfuric Acid");
    expect(acidTemplate?.recipes?.every(recipe => recipe["Lead Ingot"])).toBe(true);
  });

  it("defines Cats as a live, locally produced pest-control good", () => {
    goodsModule.restoreDefaults();

    const cats = getGoods().find(good => good.name === "Cats");
    expect(cats).toMatchObject({
      unit: "head",
      tags: expect.arrayContaining(["liveAnimal", "pestControl"]),
      biomeOutputByTag: { arable: 0.005, grassland: 0.003 }
    });
    expect(cats?.trade).toMatchObject({ distancePremium: -2, lossRisk: 5 });
    expect(cats?.cargo?.handlingClass).toBe("live");
  });

  it("tags every default head-counted animal as live while excluding carcass goods", () => {
    goodsModule.restoreDefaults();

    const headCountedGoods = getGoods().filter(good => good.unit === "head");
    expect(headCountedGoods).not.toHaveLength(0);
    expect(headCountedGoods.every(good => good.tags.includes("liveAnimal"))).toBe(true);
    expect(getGoods().find(good => good.name === "Game")?.tags).not.toContain("liveAnimal");
    expect(getGoods().find(good => good.name === "Whales")?.tags).not.toContain("liveAnimal");
  });

  it("adds Cats once to catalogues saved before the good existed", () => {
    setGoods([{ i: 7, name: "Legacy good", tags: [], value: 1, unit: "unit", icon: "legacy", color: "#000000" }]);

    expect(migrateLiveCatsGood()).toBe(true);
    expect(getGoods().find(good => good.name === "Cats")).toMatchObject({ i: 8, unit: "head" });
    expect(migrateLiveCatsGood()).toBe(false);
  });

  it("defines Dogs as a live, locally produced herding good (docs/plan/biome-goods-producer-ecosystem.md §5.4)", () => {
    goodsModule.restoreDefaults();

    const dogs = getGoods().find(good => good.name === "Dogs");
    expect(dogs).toMatchObject({
      unit: "head",
      tags: expect.arrayContaining(["liveAnimal", "herding"]),
      biomeOutputByTag: { grassland: 0.02, nomadic: 0.02, scrub: 0.015, mountain: 0.01 }
    });
    expect(dogs?.trade).toMatchObject({ distancePremium: -2, lossRisk: 5 });
    expect(dogs?.cargo?.handlingClass).toBe("live");
  });

  it("adds Dogs once to catalogues saved before the good existed", () => {
    setGoods([{ i: 7, name: "Legacy good", tags: [], value: 1, unit: "unit", icon: "legacy", color: "#000000" }]);

    expect(migrateLiveDogsGood()).toBe(true);
    expect(getGoods().find(good => good.name === "Dogs")).toMatchObject({ i: 8, unit: "head" });
    expect(migrateLiveDogsGood()).toBe(false);
  });

  it("adds the crop-level staple catalogue once to older saves without replacing Grain", () => {
    setGoods([
      { i: 7, name: "Grain", tags: ["food", "stapleFood"], value: 1, unit: "wain", icon: "grain", color: "#fff" }
    ]);

    expect(migrateStapleCropGoods()).toBe(true);
    expect(getGoods().find(good => good.name === "Wheat")?.crop?.kind).toBe("cereal");
    expect(getGoods().find(good => good.name === "Peas")?.crop?.kind).toBe("legume");
    expect(getGoods().find(good => good.name === "Turnips")?.crop?.kind).toBe("tuber");
    expect(getGoods().find(good => good.name === "Grain")?.i).toBe(7);
    expect(migrateStapleCropGoods()).toBe(false);
  });

  it("replaces legacy staple rainfall bands in an existing catalogue", () => {
    setGoods([
      {
        i: 7,
        name: "Wheat",
        tags: ["food", "stapleFood"],
        value: 1,
        unit: "wain",
        icon: "grain",
        color: "#fff",
        crop: {
          kind: "cereal",
          yieldMultiplier: 1.05,
          temperature: { min: 2, idealMin: 8, idealMax: 18, max: 24 },
          precipitation: { min: 18, idealMin: 30, idealMax: 60, max: 80 },
          soils: ["loam", "alluvial", "clay"]
        }
      }
    ]);

    expect(migrateStapleCropGoods()).toBe(true);
    expect(getGoods().find(good => good.name === "Wheat")?.crop?.precipitation).toEqual({
      min: 2.5,
      idealMin: 7.5,
      idealMax: 9,
      max: 16
    });
    expect(migrateStapleCropGoods()).toBe(false);
  });

  it("splits a saved Dyes into the field crop Woad on its id, and adds Madder and Kermes", () => {
    setGoods([
      {
        i: 2,
        name: "Dyes",
        tags: ["luxury"],
        value: 8,
        unit: "bag",
        icon: "good-dyes",
        color: "#fecdea",
        chance: 1,
        distribution: LEGACY_DYES_DISTRIBUTION
      },
      {
        i: 5,
        name: "Tapestries",
        tags: ["luxury"],
        value: 45,
        unit: "hanging",
        icon: "good-tapestries",
        color: "#6b3fa0",
        chance: 0,
        recipes: [{ 9: 0.3, 2: 1 }]
      }
    ]);
    setGoodCellColumn(Uint16Array.from([2, 0, 2, 0]));

    expect(migrateDyeCropGoods()).toBe(true);
    const byName = (name: string) => getGoods().find(good => good.name === name);
    const woad = byName("Woad")!;
    expect(woad.i).toBe(2);
    expect(woad.perennialCrop?.kind).toBe("dye");
    expect(woad.distribution).toBeUndefined();
    expect(woad.chance).toBe(0);
    expect(Array.from(getGoodCellColumn())).toEqual([0, 0, 0, 0]);
    const madder = byName("Madder")!;
    expect(madder.perennialCrop?.kind).toBe("dye");
    expect(byName("Tapestries")?.recipes).toEqual([
      { 9: 0.3, 2: 1 },
      { 9: 0.3, [madder.i]: 1 }
    ]);
    expect(byName("Kermes")?.distribution).toBeTruthy();
    expect(byName("Dyes")).toBeUndefined();
    expect(migrateDyeCropGoods()).toBe(false);
  });

  it("dyes a saved wool cloth on its saved wool, and weaves the blankets of the added undyed cloth", () => {
    const shipped = (name: string, i: number, recipes?: Record<number, number>[]) => ({
      ...goodsModule.getDefaultGood(name)!,
      i,
      ...(recipes ? { recipes } : {})
    });
    setGoods([
      shipped("Wool", 1),
      shipped("Woad", 2),
      shipped("Madder", 3),
      shipped("Kermes", 4),
      shipped("Wool Cloth", 5, [{ 1: 6 }]),
      shipped("Fine Wool Cloth", 6, [{ 1: 0.3 }]),
      shipped("Wool Blankets", 7, [{ 5: 0.07 }]),
      shipped("Wool Garments", 8, [{ 5: 1.1 }])
    ]);

    expect(migrateDyedWoolClothGoods()).toBe(true);
    const byName = (name: string) => getGoods().find(good => good.name === name)!;
    expect(byName("Wool Cloth").recipes).toEqual([
      { 1: 6, 2: DYE_BAGS_PER_WOOL_CLOTH },
      { 1: 6, 3: DYE_BAGS_PER_WOOL_CLOTH }
    ]);
    expect(byName("Fine Wool Cloth").recipes).toEqual([
      { 1: 0.3, 2: DYE_BAGS_PER_FINE_WOOL_CLOTH },
      { 1: 0.3, 3: DYE_BAGS_PER_FINE_WOOL_CLOTH }
    ]);
    const undyed = byName("Undyed Wool Cloth");
    expect(undyed.recipes).toEqual([{ 1: 6 }]);
    expect(byName("Undyed Wool Garments").recipes).toEqual([{ [undyed.i]: CLOTH_LOTS_PER_GARMENT }]);
    expect(byName("Wool Blankets").recipes).toEqual([{ [undyed.i]: 0.07 }]);
    expect(byName("Scarlet Cloth").recipes).toEqual([{ 6: 1, 4: KERMES_BAGS_PER_SCARLET_CLOTH }]);
    expect(byName("Wool Garments").recipes).toEqual([{ 5: 1.1 }]);
    expect(migrateDyedWoolClothGoods()).toBe(false);
  });

  it("keeps a wool cloth recipe edited to anything but wool alone", () => {
    setGoods([
      { ...goodsModule.getDefaultGood("Wool")!, i: 1 },
      { ...goodsModule.getDefaultGood("Woad")!, i: 2 },
      { ...goodsModule.getDefaultGood("Madder")!, i: 3 },
      { ...goodsModule.getDefaultGood("Kermes")!, i: 4 },
      { ...goodsModule.getDefaultGood("Wool Cloth")!, i: 5, recipes: [{ 1: 4, 9: 1 }] }
    ]);
    migrateDyedWoolClothGoods();
    expect(getGoods().find(good => good.name === "Wool Cloth")!.recipes).toEqual([{ 1: 4, 9: 1 }]);
  });

  it("adds Pewter on the saved tin and lead ingot ids", () => {
    setGoods([
      { ...goodsModule.getDefaultGood("Tin Ingot")!, i: 4 },
      { ...goodsModule.getDefaultGood("Lead Ingot")!, i: 9 }
    ]);
    expect(migratePewterGood()).toBe(true);
    const pewter = getGoods().find(good => good.name === "Pewter")!;
    expect(pewter.i).toBe(10);
    expect(pewter.recipes).toEqual([{ 4: 0.08, 9: 0.02 }]);
    expect(migratePewterGood()).toBe(false);
  });

  it("migrates orchard goods and replaces legacy olive biome production", () => {
    setGoods([
      {
        i: 7,
        name: "Olives",
        tags: ["food"],
        value: 3,
        unit: "barrel",
        icon: "good-olives",
        color: "#BDBD7D",
        chance: 3,
        distribution: 'biomeTag("scrub")',
        biomeOutputByTag: { scrub: 0.15, arable: 0.05 }
      }
    ]);

    expect(migratePerennialFruitGoods()).toBe(true);
    const olives = getGoods().find(good => good.name === "Olives");
    expect(olives?.perennialCrop?.kind).toBe("orchard");
    expect(olives?.biomeOutputByTag).toBeUndefined();
    expect(olives?.distribution).toBeUndefined();
    expect(olives?.chance).toBe(0);
    expect(getGoods().map(good => good.name)).toEqual(
      expect.arrayContaining(["Apples", "Pears", "Plums", "Figs", "Lemons", "Dried Fruits"])
    );
    const driedFruits = getGoods().find(good => good.name === "Dried Fruits");
    expect(driedFruits?.recipes).toHaveLength(4);
    const apples = getGoods().find(good => good.name === "Apples")!;
    const pears = getGoods().find(good => good.name === "Pears")!;
    expect(driedFruits?.recipes?.find(recipe => recipe[apples.i])?.[apples.i]).toBeCloseTo(2.4);
    expect(driedFruits?.recipes?.find(recipe => recipe[pears.i])?.[pears.i]).toBeCloseTo(7 / 3);
    expect(migratePerennialFruitGoods()).toBe(false);
  });

  it("migrates Dates from biome output to the climate-driven date-palm profile", () => {
    setGoods([
      {
        i: 7,
        name: "Dates",
        tags: ["food"],
        value: 7,
        unit: "chest",
        icon: "good-dates",
        color: "#dbb2a3",
        chance: 2,
        distribution: "biome(1)",
        biomeOutput: { 1: 0.1 }
      }
    ]);

    expect(migratePerennialFruitGoods()).toBe(true);
    const dates = getGoods().find(good => good.name === "Dates");
    expect(dates).toMatchObject({
      chance: 0,
      perennialCrop: {
        kind: "orchard",
        temperature: { min: 10, idealMin: 26, idealMax: 45, max: 52 },
        precipitation: { min: 1, idealMin: 2, idealMax: 3, max: 4 }
      }
    });
    expect(dates?.biomeOutput).toBeUndefined();
    expect(dates?.distribution).toBeUndefined();
    expect(migratePerennialFruitGoods()).toBe(false);
  });

  it("adds cider and perry with recipes using the saved catalogue's fruit and barrel ids", () => {
    setGoods([
      { i: 7, name: "Apples", tags: ["food"], value: 2.2, unit: "lot", icon: "", color: "" },
      { i: 11, name: "Pears", tags: ["food"], value: 2.4, unit: "lot", icon: "", color: "" },
      { i: 19, name: "Barrels", tags: [], value: 2, unit: "barrel", icon: "", color: "" }
    ]);

    expect(migratePerennialFruitGoods()).toBe(true);
    expect(getGoods().find(good => good.name === "Cider")?.tags).toContain("orchardDrink");
    expect(getGoods().find(good => good.name === "Cider")?.recipes).toEqual([{ 7: 1.5, 19: 0.4 }]);
    expect(getGoods().find(good => good.name === "Perry")?.recipes).toEqual([{ 11: 1.5, 19: 0.4 }]);
    expect(migratePerennialFruitGoods()).toBe(false);
  });

  it("replaces legacy perennial rainfall bands in an existing catalogue", () => {
    setGoods([
      {
        i: 7,
        name: "Lemons",
        tags: ["food", "fruit", "freshFood", "perennialCrop"],
        value: 3.2,
        unit: "1,000 kg lemon lot",
        icon: "good-unknown",
        color: "#d9c94b",
        perennialCrop: {
          kind: "orchard",
          temperature: { min: 12, idealMin: 15, idealMax: 28, max: 36 },
          precipitation: { min: 30, idealMin: 100, idealMax: 150, max: 220 },
          soils: ["loam", "sandy", "alluvial"],
          maximumLandShare: 0.18,
          areaHectaresPerPerson: 0.008,
          laborDaysPerHectare: 26,
          yieldLotsPerHectarePerMonth: 0.025
        }
      }
    ]);

    expect(migratePerennialFruitGoods()).toBe(true);
    expect(getGoods().find(good => good.name === "Lemons")?.perennialCrop?.precipitation).toEqual({
      min: 3,
      idealMin: 10,
      idealMax: 23,
      max: 40
    });
    expect(migratePerennialFruitGoods()).toBe(false);
  });

  it("defines Grapes as a harvested good with no biomeOutputByTag (docs/plan/biome-goods-producer-ecosystem.md §5.3)", () => {
    goodsModule.restoreDefaults();

    const grapes = getGoods().find(good => good.name === "Grapes");
    expect(grapes).toMatchObject({
      unit: "1,000 kg grape lot",
      tags: expect.arrayContaining(["food", "freshFood", "perennialCrop"]),
      perennialCrop: { kind: "vine" }
    });
    expect(grapes?.biomeOutputByTag).toBeUndefined();
    expect(grapes?.biomeOutput).toBeUndefined();
  });

  it("defines Wine as a { Grapes, container } recipe good, no longer directly biome-produced", () => {
    goodsModule.restoreDefaults();

    const wine = getGoods().find(good => good.name === "Wine");
    const grapes = getGoods().find(good => good.name === "Grapes");
    const barrels = getGoods().find(good => good.name === "Barrels");
    expect(wine?.biomeOutputByTag).toBeUndefined();
    expect(wine?.distribution).toBeUndefined();
    const pomace = getGoods().find(good => good.name === "Pomace");
    const ceramics = getGoods().find(good => good.name === "Ceramics");
    const glass = getGoods().find(good => good.name === "Glass");
    // Casks, amphorae or bottles, each at the trip's loss of the set a cask holds.
    expect(wine?.recipes).toEqual([
      { [grapes!.i]: 0.26, [barrels!.i]: 0.08 },
      { [grapes!.i]: 0.26, [ceramics!.i]: 0.0129 },
      { [grapes!.i]: 0.26, [glass!.i]: 0.0258 }
    ]);
    expect(wine?.byproducts).toEqual([{ [pomace!.i]: 0.0572 }, { [pomace!.i]: 0.0572 }, { [pomace!.i]: 0.0572 }]);
  });

  it("migrates recognized Wood recipes with saved ids, preserves edited recipes and repeats without changes", () => {
    goodsModule.restoreDefaults();
    const goods = getGoods();
    const idMap = new Map(goods.map(good => [good.i, good.i + 300]));
    for (const good of goods) {
      good.i += 300;
      for (const rows of [good.recipes, good.byproducts])
        if (rows) {
          for (let index = 0; index < rows.length; index++) {
            const row = rows[index];
            if (row)
              rows[index] = Object.fromEntries(Object.entries(row).map(([id, amount]) => [idMap.get(+id)!, amount]));
          }
        }
    }
    const byName = new Map(goods.map(good => [good.name, good]));
    for (const [name, recipes] of Object.entries(LEGACY_WOOD_RECIPES)) {
      const good = byName.get(name)!;
      good.recipes = recipes.map(recipe =>
        Object.fromEntries(Object.entries(recipe).map(([name, amount]) => [byName.get(name)!.i, amount]))
      );
      delete good.byproducts;
    }
    const edited = byName.get("Instruments")!;
    edited.recipes = [{ [byName.get("Wood")!.i]: 0.123 }];
    const editedBefore = structuredClone(edited);
    const markets = [{ i: 1, goods: { [byName.get("Wood")!.i]: { stock: 2.5, price: 7 } } }];
    setMarkets(markets as never);
    const stockBefore = structuredClone(markets);
    expect(migrateWoodPhysicalRecipes()).toBe(true);
    expect(byName.get("Charcoal")!.recipes).toEqual([{ [byName.get("Wood")!.i]: CHARCOAL_WOOD_PER_LOT }]);
    expect(byName.get("Steamship")!.recipes).toBeUndefined();
    expect(edited).toEqual(editedBefore);
    expect(markets).toEqual(stockBefore);
    setGoods(JSON.parse(JSON.stringify(getGoods())));
    expect(migrateWoodPhysicalRecipes()).toBe(false);
    expect(migratePomaceDistillationGoods()).toBe(false);
    expect(migrateWoodPhysicalRecipes()).toBe(false);
  });

  it("retains a custom Wood co-product instead of silently replacing the process", () => {
    goodsModule.restoreDefaults();
    const charcoal = getGoods().find(good => good.name === "Charcoal")!;
    const wood = getGoods().find(good => good.name === "Wood")!;
    const ash = getGoods().find(good => good.name === "Ash")!;
    charcoal.recipes = [{ [wood.i]: 1.5 }];
    charcoal.byproducts = [{ [ash.i]: 2 }];
    const before = structuredClone(charcoal);
    migrateWoodPhysicalRecipes();
    expect(charcoal).toEqual(before);
  });

  it("adds Grapes once to catalogues saved before Phase 4", () => {
    setGoods([{ i: 7, name: "Legacy good", tags: [], value: 1, unit: "unit", icon: "legacy", color: "#000000" }]);

    expect(migrateGrapesGood()).toBe(true);
    expect(getGoods().find(good => good.name === "Grapes")).toMatchObject({ i: 8, unit: "1,000 kg grape lot" });
    expect(migrateGrapesGood()).toBe(false);
  });

  it("does not add Raisins until Grapes has been migrated into the save first", () => {
    setGoods([{ i: 7, name: "Legacy good", tags: [], value: 1, unit: "unit", icon: "legacy", color: "#000000" }]);
    expect(migrateRaisinsGood()).toBe(false);
    expect(getGoods().find(good => good.name === "Raisins")).toBeUndefined();
  });

  it("adds Raisins once Grapes exists, recipe keyed by this save's actual Grapes id", () => {
    setGoods([
      { i: 7, name: "Legacy good", tags: [], value: 1, unit: "unit", icon: "legacy", color: "#000000" },
      { i: 8, name: "Grapes", tags: ["food", "freshFood"], value: 2, unit: "basket", icon: "icon", color: "#fff" }
    ]);

    expect(migrateRaisinsGood()).toBe(true);
    const raisins = getGoods().find(good => good.name === "Raisins");
    expect(raisins).toMatchObject({ i: 9, unit: "250 kg raisins lot", recipes: [{ 8: 1 }] });
    expect(migrateRaisinsGood()).toBe(false);
  });

  it("adds Pomace goods and upgrades combustion and distillation byproducts for old catalogues", () => {
    goodsModule.restoreDefaults();
    const preservedIds = new Map(getGoods().map(good => [good.name, good.i]));
    setGoods(getGoods().filter(good => good.name !== "Pomace" && good.name !== "Pomace Wine"));

    const wine = getGoods().find(good => good.name === "Wine")!;
    const liquor = getGoods().find(good => good.name === "Liquor")!;
    delete wine.byproducts;
    delete liquor.byproducts;
    liquor.recipes = liquor.recipes?.slice(0, 12);

    expect(migratePomaceDistillationGoods()).toBe(true);
    const pomace = getGoods().find(good => good.name === "Pomace")!;
    const pomaceWine = getGoods().find(good => good.name === "Pomace Wine")!;
    const ash = getGoods().find(good => good.name === "Ash")!;
    migrateWoodPhysicalRecipes();
    const upgradedLiquor = getGoods().find(good => good.name === "Liquor")!;
    expect(pomace.i).toBeGreaterThan(Math.max(...preservedIds.values()));
    expect(pomaceWine.recipes).toEqual([{ [pomace.i]: 0.12, [preservedIds.get("Barrels")!]: 0.08 }]);
    // One Pomace entry for each container Wine goes out in.
    expect(getGoods().find(good => good.name === "Wine")?.byproducts).toEqual([
      { [pomace.i]: 0.0572 },
      { [pomace.i]: 0.0572 },
      { [pomace.i]: 0.0572 }
    ]);
    expect(upgradedLiquor.recipes).toHaveLength(15);
    expect(upgradedLiquor.byproducts).toEqual(
      Array.from({ length: 15 }, () => ({ [ash.i]: LIQUOR_WOOD_PER_LOT * ASH_LOTS_PER_WOOD_LOT }))
    );
    expect(migratePomaceDistillationGoods()).toBe(false);
  });

  it("reprices smelted metals in a saved catalogue only where the old default is still in place", () => {
    worldContext.options = {
      gunpowderEraEnabled: true,
      historicalPeriod: "highMedieval"
    } as typeof worldContext.options;
    goodsModule.restoreDefaults();
    const byName = (name: string) => getGoods().find(good => good.name === name)!;
    // A save from before the repricing: old defaults, Bullets scaled by the period's 1.8.
    for (const [name, [before]] of Object.entries(SMELTED_METAL_REPRICING)) byName(name).value = before;
    byName("Bullets").value = 6 * 1.8;
    byName("Tin Ingot").value = 12; // set by the player in the Goods editor

    expect(migrateSmeltedMetalValues()).toBe(true);
    expect(byName("Iron Ingot").value).toBe(8);
    expect(byName("Lead Ingot").value).toBe(7);
    expect(byName("Bullets").value).toBeCloseTo(9 * 1.8, 2);
    expect(byName("Tin Ingot").value).toBe(12);
    expect(migrateSmeltedMetalValues()).toBe(false);
  });

  it("reprices copper and bronze only in a saved catalogue whose Charcoal is already at its 1300 value", () => {
    goodsModule.restoreDefaults();
    const byName = (name: string) => getGoods().find(good => good.name === name)!;
    byName("Copper Ingot").value = 8.5;
    byName("Bronze").value = 10;
    byName("Charcoal").value = 3;

    // Charcoal still at 3: its copper furnaces burn the old sack a tonne, and the copper keeps its value.
    expect(migrateCopperCharcoalValues()).toBe(false);
    expect(byName("Copper Ingot").value).toBe(8.5);

    byName("Charcoal").value = 0.05;
    byName("Bronze").value = 15; // set by the player in the Goods editor
    expect(migrateCopperCharcoalValues()).toBe(true);
    expect(byName("Copper Ingot").value).toBe(35.2);
    expect(byName("Bronze").value).toBe(15);
    expect(migrateCopperCharcoalValues()).toBe(false);
  });

  it("reprices the textiles, flour and bread of a saved catalogue only where the old figures are still in place", () => {
    goodsModule.restoreDefaults();
    const byName = (name: string) => getGoods().find(good => good.name === name)!;
    for (const [name, [before]] of Object.entries(WEIGHT_REPRICING)) byName(name).value = before;
    byName("Wool").value = 3; // set by the player in the Goods editor
    byName("Sails").recipes = [{ [byName("Cloth").i]: 1 }, { [byName("Linen").i]: 1 }];
    byName("Tapestries").recipes = [{ [byName("Cloth").i]: 2, [byName("Woad").i]: 1 }];
    byName("Flour").recipes = [{ [byName("Grain").i]: 1 }];
    byName("Flour").demandCoverage = { food: 0.3 };
    byName("Bread").recipes = [{ [byName("Flour").i]: 1 }];
    byName("Bread").demandCoverage = { food: 1 };

    expect(migrateWeightRepricing()).toBe(true);
    expect(byName("Wool").value).toBe(3);
    expect(byName("Cloth").value).toBe(98);
    expect(byName("Salt").value).toBe(0.04);
    expect(byName("Sails").recipes).toEqual([{ [byName("Cloth").i]: 0.15 }, { [byName("Linen").i]: 1 }]);
    expect(byName("Tapestries").recipes).toEqual([{ [byName("Cloth").i]: 0.3, [byName("Woad").i]: 1 }]);
    expect(byName("Flour")).toMatchObject({ recipes: [{ [byName("Grain").i]: 0.134 }], demandCoverage: { food: 0.1 } });
    expect(byName("Bread")).toMatchObject({ recipes: [{ [byName("Flour").i]: 0.3 }], demandCoverage: { food: 0.03 } });
    expect(migrateWeightRepricing()).toBe(false);
  });

  it("brings a saved ale and cask to their new values from either old default, keeping a player's value", () => {
    goodsModule.restoreDefaults();
    const byName = (name: string) => getGoods().find(good => good.name === name)!;
    byName("Beer").value = 4;
    byName("Barrels").value = 2;
    byName("Wine").value = 1.28;

    expect(migrateWeightRepricing()).toBe(true);
    expect(byName("Beer").value).toBe(1.5);
    expect(byName("Barrels").value).toBe(0.1);
    byName("Beer").value = 2.4;
    expect(migrateWeightRepricing()).toBe(true);
    expect(byName("Beer").value).toBe(1.5);
    byName("Barrels").value = 3; // set by the player in the Goods editor
    expect(migrateWeightRepricing()).toBe(false);
    expect(byName("Barrels").value).toBe(3);
  });

  it("moves saved Salt from the taxed 0.45 or the first step's 0.08 to the untaxed value, keeping a player's value", () => {
    goodsModule.restoreDefaults();
    const salt = getGoods().find(good => good.name === "Salt")!;
    salt.value = 0.45;

    expect(migrateUntaxedSaltValue()).toBe(true);
    expect(salt.value).toBe(0.04);
    salt.value = 0.08;
    expect(migrateUntaxedSaltValue()).toBe(true);
    expect(salt.value).toBe(0.04);
    expect(migrateUntaxedSaltValue()).toBe(false);
    salt.value = 0.6; // set by the player in the Goods editor
    expect(migrateUntaxedSaltValue()).toBe(false);
    expect(salt.value).toBe(0.6);
  });

  it("moves saved Linen from bolts to 200 kg bales, a tenth of the stock, once", () => {
    goodsModule.restoreDefaults();
    const linen = getGoods().find(good => good.name === "Linen")!;
    linen.unit = "bolt";
    setMarkets([{ i: 1, centerBurgId: 1, color: "#fff", goods: { [linen.i]: { stock: 50, price: 6 } } }] as never);

    expect(migrateLinenBale()).toBe(true);
    expect(linen.unit).toBe("bale");
    expect(getMarkets()[0].goods[linen.i].stock).toBe(5);
    expect(migrateLinenBale()).toBe(false);
  });

  it("moves saved Ink from 1 L bottles to 120 L barrels, a 120th of the stock, once", () => {
    goodsModule.restoreDefaults();
    const ink = getGoods().find(good => good.name === "Ink")!;
    ink.unit = "bottle";
    setMarkets([{ i: 1, centerBurgId: 1, color: "#fff", goods: { [ink.i]: { stock: 240, price: 7 } } }] as never);

    expect(migrateInkBarrel()).toBe(true);
    expect(ink.unit).toBe("barrel");
    expect(getMarkets()[0].goods[ink.i].stock).toBe(2);
    expect(migrateInkBarrel()).toBe(false);
  });

  it("moves saved Rennet from 1 L vials to 120 L barrels, a 120th of the stock, once", () => {
    goodsModule.restoreDefaults();
    const rennet = getGoods().find(good => good.name === "Rennet")!;
    rennet.unit = "vial";
    setMarkets([{ i: 1, centerBurgId: 1, color: "#fff", goods: { [rennet.i]: { stock: 240, price: 4 } } }] as never);

    expect(migrateRennetBarrel()).toBe(true);
    expect(rennet.unit).toBe("barrel");
    expect(getMarkets()[0].goods[rennet.i].stock).toBe(2);
    expect(migrateRennetBarrel()).toBe(false);
  });

  it("removes age-blind Rennet recipes once, preserving stock and unrelated custom recipes", () => {
    goodsModule.restoreDefaults();
    const byName = (name: string) => getGoods().find(good => good.name === name)!;
    const rennet = byName("Rennet");
    expect(rennet.recipes).toBeUndefined();
    rennet.recipes = [{ [byName("Cattle").i]: 4.8 }, { [byName("Sheep").i]: 12 }, { [byName("Goats").i]: 10 }];
    setMarkets([{ i: 1, centerBurgId: 1, color: "#fff", goods: { [rennet.i]: { stock: 0.25, price: 40 } } }]);
    expect(migrateRennetCalfContract()).toBe(true);
    expect(rennet.recipes).toBeUndefined();
    expect(getMarkets()[0].goods[rennet.i]).toEqual({ stock: 0.25, price: 40 });
    expect(migrateWeightRepricing()).toBe(false);
    expect(migrateRennetCalfContract()).toBe(false);

    const customRecipe = { [byName("Ash").i]: 0.1 };
    rennet.recipes = [{ [byName("Cattle").i]: 0.03 }, customRecipe];
    rennet.byproducts = [{ [byName("Leather").i]: 1 }, { [byName("Salt").i]: 0.01 }];
    expect(migrateRennetCalfContract()).toBe(true);
    expect(rennet.recipes).toEqual([customRecipe]);
    expect(rennet.byproducts).toEqual([{ [byName("Salt").i]: 0.01 }]);
    expect(migrateRennetCalfContract()).toBe(false);
  });

  it("drops saved Leather recipes, since a hide comes with the carcass, once", () => {
    goodsModule.restoreDefaults();
    const leather = getGoods().find(good => good.name === "Leather")!;
    const cattle = getGoods().find(good => good.name === "Cattle")!;
    leather.recipes = [{ [cattle.i]: 1 }];

    expect(migrateLeatherByproduct()).toBe(true);
    expect(leather.recipes).toBeUndefined();
    expect(migrateLeatherByproduct()).toBe(false);
  });

  it("turns saved Beeswax into a recipe-less 100 kg block with a tenth of the stock, once", () => {
    goodsModule.restoreDefaults();
    const wax = getGoods().find(good => good.name === "Beeswax")!;
    const honey = getGoods().find(good => good.name === "Honey")!;
    wax.recipes = [{ [honey.i]: 0.5 }];
    setMarkets([{ i: 1, centerBurgId: 1, color: "#fff", goods: { [wax.i]: { stock: 30, price: 5 } } }] as never);

    expect(migrateBeeswaxByproduct()).toBe(true);
    expect(wax.recipes).toBeUndefined();
    expect(getMarkets()[0].goods[wax.i].stock).toBe(3);
    expect(migrateBeeswaxByproduct()).toBe(false);
  });

  it("gives saved forest-only Honey the heath, steppe, scrub and farmland at the sources' harvest, but keeps edited lands", () => {
    goodsModule.restoreDefaults();
    const honey = getGoods().find(good => good.name === "Honey")!;
    honey.distribution = 'biomeTag("forest")';
    honey.biomeOutputByTag = { forest: 0.04 };

    expect(migrateHoneyForageLands()).toBe(true);
    expect(honey.biomeOutputByTag).toEqual({ forest: 0.6, grassland: 0.6, scrub: 0.2, arable: 0.2 });
    expect(migrateHoneyForageLands()).toBe(false);

    honey.distribution = 'biomeTag("forest")';
    honey.biomeOutputByTag = { forest: 0.06 };
    expect(migrateHoneyForageLands()).toBe(false);
    expect(honey.biomeOutputByTag).toEqual({ forest: 0.06 });
  });

  it("retires saved Ash's Wood recipe and building share and reprices Ash and Potash against grain, but keeps an edited recipe", () => {
    goodsModule.restoreDefaults();
    const ash = getGoods().find(good => good.name === "Ash")!;
    const potash = getGoods().find(good => good.name === "Potash")!;
    const wood = getGoods().find(good => good.name === "Wood")!;
    expect(ash.recipes).toBeUndefined();
    expect(potash.recipes).toEqual([{ [ash.i]: 24 }]);

    expect(ash.demandCoverage).toEqual({});
    ash.recipes = [{ [wood.i]: 1 / ASH_LOTS_PER_WOOD_LOT }];
    ash.demandCoverage = { construction: 0.2 };
    ash.value = 1.5;
    potash.value = 3;
    expect(migrateHearthAshGoods()).toBe(true);
    expect(ash.recipes).toBeUndefined();
    expect(ash.demandCoverage).toEqual({});
    expect(migrateHearthAshGoods()).toBe(false);
    expect(migrateWeightRepricing()).toBe(true);
    expect(ash.value).toBe(0.012);
    expect(potash.value).toBe(0.9);

    ash.recipes = [{ [wood.i]: 0.5 }];
    expect(migrateHearthAshGoods()).toBe(false);
    expect(ash.recipes).toEqual([{ [wood.i]: 0.5 }]);
  });

  it("gives saved warm-only Clay and White sand the shores and rivers of the cold forests, but keeps an edited rule", () => {
    goodsModule.restoreDefaults();
    const clay = getGoods().find(good => good.name === "Clay")!;
    const sand = getGoods().find(good => good.name === "White sand")!;
    const current = clay.distribution;
    expect(sand.distribution).toBe(current);
    clay.distribution = "minTemp(8) && (shore(1) || river())";
    sand.distribution = "minTemp(8) && (shore(1) || river())";

    expect(migrateColdLandShoreDeposits()).toBe(true);
    expect(clay.distribution).toBe(current);
    expect(sand.distribution).toBe(current);
    expect(migrateColdLandShoreDeposits()).toBe(false);

    clay.distribution = "minTemp(12) && river()";
    expect(migrateColdLandShoreDeposits()).toBe(false);
    expect(clay.distribution).toBe("minTemp(12) && river()");
  });

  it("adds Barilla, the soda-glass recipe and Castile Soap to a saved catalogue on that save's own ids", () => {
    goodsModule.restoreDefaults();
    const sand = getGoods().find(good => good.name === "White sand")!;
    const saved = getGoods()
      .filter(good => good.name !== "Barilla" && good.name !== "Castile Soap")
      .map(good => (good.i === sand.i ? { ...good, i: 900 } : good));
    const glass = saved.find(good => good.name === "Glass")!;
    glass.recipes = glass.recipes!.slice(0, 2);
    const soap = saved.find(good => good.name === "Soap")!;
    const oil = saved.find(good => good.name === "Oil")!;
    const sodaAsh = saved.find(good => good.name === "Soda Ash")!;
    setGoods(saved);

    expect(migrateBarillaGood()).toBe(true);
    const barilla = getGoods().find(good => good.name === "Barilla")!;
    expect(barilla.i).toBe(901);
    expect(glass.recipes!.at(-1)).toEqual({ 900: 1, 901: 1.6 });
    expect(migrateBarillaGood()).toBe(false);
    expect(glass.recipes).toHaveLength(3);

    // A save of docs/plan/barilla-soap.md made the hard soap a fifth Soap recipe.
    soap.recipes = [...soap.recipes!, { [oil.i]: 0.65, 901: 0.38 }];
    expect(migrateCastileSoapGood()).toBe(true);
    expect(soap.recipes).toHaveLength(2);
    expect(soap.recipes!.some(recipe => 901 in recipe)).toBe(false);
    const castile = getGoods().find(good => good.name === "Castile Soap")!;
    expect(castile.i).toBe(902);
    expect(castile.recipes).toEqual([
      { [oil.i]: 0.65, 901: 0.38 },
      { [oil.i]: 0.65, [sodaAsh.i]: 0.12 }
    ]);
    expect(migrateCastileSoapGood()).toBe(false);
    expect(getGoods().filter(good => good.name === "Castile Soap")).toHaveLength(1);
  });

  it("takes the olive recipe from Soap in a saved catalogue", () => {
    goodsModule.restoreDefaults();
    const soap = getGoods().find(good => good.name === "Soap")!;
    const olives = getGoods().find(good => good.name === "Olives")!;
    const potash = getGoods().find(good => good.name === "Potash")!;
    soap.recipes = [{ [olives.i]: 1, [potash.i]: 0.3 }, ...soap.recipes!];

    expect(migrateOliveSoapRecipe()).toBe(true);
    expect(soap.recipes!.some(recipe => olives.i in recipe)).toBe(false);
    expect(soap.recipes).toHaveLength(2);
    expect(migrateOliveSoapRecipe()).toBe(false);
  });

  it("takes the live-cow recipe from Soap and halves the tallow of a saved catalogue", () => {
    goodsModule.restoreDefaults();
    const byName = new Map(getGoods().map(good => [good.name, good]));
    const soap = byName.get("Soap")!;
    const [cattle, tallow, potash, caustic] = ["Cattle", "Tallow", "Potash", "Caustic Soda"].map(
      name => byName.get(name)!.i
    );
    soap.value = 6;
    byName.get("Castile Soap")!.value = 12;
    soap.recipes = [
      { [cattle]: 1, [potash]: 0.3 },
      { [tallow]: 1, [potash]: 0.3 },
      { [tallow]: 1, [caustic]: 0.15 }
    ];

    expect(migrateSoap1300()).toBe(true);
    expect(soap.value).toBe(2);
    expect(byName.get("Castile Soap")!.value).toBe(4);
    expect(soap.recipes).toEqual([
      { [tallow]: 0.5, [potash]: 0.15 },
      { [tallow]: 0.5, [caustic]: 0.06 }
    ]);
    expect(migrateSoap1300()).toBe(false);
  });

  it("adds Mead to a saved catalogue on that save's own Honey and Barrels ids", () => {
    goodsModule.restoreDefaults();
    const honey = getGoods().find(good => good.name === "Honey")!;
    const barrels = getGoods().find(good => good.name === "Barrels")!;
    setGoods(
      getGoods()
        .filter(good => good.name !== "Mead")
        .map(good => (good.i === honey.i ? { ...good, i: 900 } : good))
    );

    expect(migrateMeadGood()).toBe(true);
    const mead = getGoods().find(good => good.name === "Mead")!;
    expect(mead.i).toBe(901);
    const ceramics = getGoods().find(good => good.name === "Ceramics")!;
    const glass = getGoods().find(good => good.name === "Glass")!;
    expect(mead.recipes).toEqual([
      { 900: 1000 / 5 / 120, [barrels.i]: 0.4 },
      { 900: 1000 / 5 / 120, [ceramics.i]: 0.0645 },
      { 900: 1000 / 5 / 120, [glass.i]: 0.129 }
    ]);
    expect(migrateMeadGood()).toBe(false);
  });

  it("tars a saved catalogue's untouched rope recipes and raises the shipped coil value", () => {
    goodsModule.restoreDefaults();
    const ropes = getGoods().find(good => good.name === "Ropes")!;
    const hemp = getGoods().find(good => good.name === "Hemp")!.i;
    const reeds = getGoods().find(good => good.name === "Reeds")!.i;
    const tar = getGoods().find(good => good.name === "Tar")!.i;
    ropes.recipes = [{ [hemp]: 1 }, { [reeds]: 1 }];
    ropes.value = 3;

    expect(migrateTarredRopes()).toBe(true);
    expect(ropes.recipes).toEqual([
      { [hemp]: 0.8, [tar]: 0.6 },
      { [reeds]: 1, [tar]: 0.6 }
    ]);
    expect(ropes.value).toBe(6);
    expect(migrateTarredRopes()).toBe(false);
  });

  it("upgrades legacy Wood-to-Coal fuel into Charcoal, Ash-to-Potash, and Slag without inventing stock", () => {
    goodsModule.restoreDefaults();
    const wood = getGoods().find(good => good.name === "Wood")!;
    const ash = getGoods().find(good => good.name === "Ash")!;
    const coal = getGoods().find(good => good.name === "Coal")!;
    const potash = getGoods().find(good => good.name === "Potash")!;
    const tools = getGoods().find(good => good.name === "Tools")!;
    const charcoal = getGoods().find(good => good.name === "Charcoal")!;

    setGoods(
      getGoods()
        .filter(good => good.name !== "Charcoal" && good.name !== "Slag")
        .map(good => {
          if (good.i === coal.i) return { ...good, recipes: [{ [wood.i]: 1.5 }], byproducts: [{ [ash.i]: 0.225 }] };
          if (good.i === potash.i) return { ...good, recipes: [{ [wood.i]: 2 }] };
          if (good.i === tools.i) return { ...good, recipes: [{ [coal.i]: 1 }] };
          return good;
        })
    );

    expect(migrateSmeltingFuelAndAshGoods()).toBe(true);
    const upgradedCoal = getGoods().find(good => good.name === "Coal")!;
    const upgradedCharcoal = getGoods().find(good => good.name === "Charcoal")!;
    const upgradedSlag = getGoods().find(good => good.name === "Slag")!;
    const upgradedPotash = getGoods().find(good => good.name === "Potash")!;
    const upgradedTools = getGoods().find(good => good.name === "Tools")!;

    expect(upgradedCoal.recipes).toBeUndefined();
    expect(upgradedCoal.byproducts).toBeUndefined();
    expect(upgradedCharcoal.recipes).toEqual([{ [wood.i]: CHARCOAL_WOOD_PER_LOT }]);
    expect(upgradedCharcoal.byproducts).toBeUndefined();
    expect(upgradedPotash.recipes).toEqual([{ [ash.i]: 24 }]);
    expect(upgradedTools.recipes).toEqual([{ [upgradedCharcoal.i]: 1 }]);
    expect(upgradedSlag.i).toBeGreaterThan(charcoal.i);
    expect(migrateSmeltingFuelAndAshGoods()).toBe(false);
  });

  it("does not upgrade Wine's recipe until Grapes and Barrels both exist in the save", () => {
    setGoods([
      {
        i: 7,
        name: "Wine",
        tags: ["food", "luxury"],
        value: 5,
        unit: "barrel",
        icon: "icon",
        color: "#fff",
        chance: 3,
        distribution: 'biomeTag("scrub")',
        biomeOutputByTag: { scrub: 0.12 }
      }
    ]);
    expect(migrateWineRecipe()).toBe(false);
    expect(getGoods()[0].recipes).toBeUndefined();
    expect(getGoods()[0].distribution).toBeDefined(); // untouched — migration didn't partially apply
  });

  it("upgrades a pre-Phase-4 Wine entry to the { Grapes, Barrels } recipe using this save's actual ids", () => {
    setGoods([
      {
        i: 7,
        name: "Wine",
        tags: ["food", "luxury"],
        value: 5,
        unit: "barrel",
        icon: "icon",
        color: "#fff",
        chance: 3,
        distribution: 'biomeTag("scrub")',
        biomeOutputByTag: { scrub: 0.12 }
      },
      { i: 8, name: "Grapes", tags: ["food", "freshFood"], value: 2, unit: "basket", icon: "icon", color: "#fff" },
      { i: 9, name: "Barrels", tags: ["naval", "storage"], value: 2, unit: "barrel", icon: "icon", color: "#fff" }
    ]);

    expect(migrateWineRecipe()).toBe(true);
    const wine = getGoods().find(good => good.name === "Wine");
    expect(wine).toMatchObject({ recipes: [{ 8: 0.26, 9: 0.08 }], chance: 0 });
    expect(wine?.distribution).toBeUndefined();
    expect(wine?.biomeOutputByTag).toBeUndefined();
    expect(migrateWineRecipe()).toBe(false); // already has recipes now
  });

  it("normalizes legacy food-processing lots without changing their Good ids", () => {
    goodsModule.restoreDefaults();
    const milk = getGoods().find(good => good.name === "Milk")!;
    const cheese = getGoods().find(good => good.name === "Cheese")!;
    const grapes = getGoods().find(good => good.name === "Grapes")!;
    const raisins = getGoods().find(good => good.name === "Raisins")!;
    const wine = getGoods().find(good => good.name === "Wine")!;
    const beer = getGoods().find(good => good.name === "Beer")!;
    const barrels = getGoods().find(good => good.name === "Barrels")!;
    const barley = getGoods().find(good => good.name === "Barley")!;
    const originalIds = [milk.i, cheese.i, grapes.i, raisins.i, wine.i, beer.i];
    milk.unit = "jug";
    milk.value = 0.1;
    cheese.unit = "wheel";
    cheese.value = 5;
    grapes.unit = "basket";
    raisins.unit = "bag";
    wine.unit = "barrel";
    wine.value = 5;
    beer.unit = "barrel";
    beer.tags = ["food"];
    beer.demandCoverage = { food: 1 };
    beer.recipes = [{ [barley.i]: 1, [barrels.i]: 1 }];

    expect(migrateFoodProcessingLotContracts()).toBe(true);
    expect([milk.i, cheese.i, grapes.i, raisins.i, wine.i, beer.i]).toEqual(originalIds);
    expect(milk).toMatchObject({ unit: "1,000 L dairy lot", value: 1 });
    expect(cheese).toMatchObject({ unit: "1,000 kg cheese lot", value: 14 });
    expect(grapes.unit).toBe("1,000 kg grape lot");
    expect(raisins.unit).toBe("250 kg raisins lot");
    expect(wine).toMatchObject({ unit: "200 L cask", value: 5 });
    expect(beer).toMatchObject({
      unit: "1,000 L ale tun",
      tags: expect.arrayContaining(["food", "beverage"]),
      demandCoverage: {},
      recipes: expect.arrayContaining([{ [barley.i]: 1, [barrels.i]: 0.4 }])
    });
    expect(migrateFoodProcessingLotContracts()).toBe(false);
  });

  it("backfills liveAnimal only for shipped living animals in old catalogues", () => {
    setGoods([
      { i: 1, name: "Cattle", tags: ["food"], value: 5, unit: "head", icon: "good-cattle", color: "#56b000" },
      { i: 2, name: "Game", tags: ["food"], value: 2, unit: "wain", icon: "good-game", color: "#c38a8a" },
      { i: 3, name: "Whales", tags: ["food"], value: 3, unit: "barrel", icon: "good-whales", color: "#7fcdff" }
    ]);

    expect(migrateLiveAnimalTags()).toBe(true);
    expect(getGoods()[0].tags).toEqual(["food", "liveAnimal"]);
    expect(getGoods()[1].tags).not.toContain("liveAnimal");
    expect(getGoods()[2].tags).not.toContain("liveAnimal");
    expect(migrateLiveAnimalTags()).toBe(false);
  });

  it("backfills the no-cold-chain tag for old raw-food catalogues without changing Whales", () => {
    setGoods([
      { i: 1, name: "Game", tags: ["food"], value: 2, unit: "wain", icon: "good-game", color: "#c38a8a" },
      { i: 2, name: "Fish", tags: ["food", "aquatic"], value: 1, unit: "wain", icon: "good-fish", color: "#7fcdff" },
      {
        i: 3,
        name: "Whales",
        tags: ["food", "aquatic", "fuel"],
        value: 3,
        unit: "barrel",
        icon: "good-whales",
        color: "#7fcdff"
      }
    ]);

    expect(migrateFreshFoodTags()).toBe(true);
    expect(getGoods()[0].tags).toContain("freshFood");
    expect(getGoods()[1].tags).toContain("freshFood");
    expect(getGoods()[2].tags).not.toContain("freshFood");
    expect(migrateFreshFoodTags()).toBe(false);
  });

  it("moves Horseshoes saved as a military good to an essential utility good, once", () => {
    setGoods([
      {
        i: 1,
        name: "Horseshoes",
        warEconomyType: "military",
        tags: ["military"],
        value: 3,
        unit: "set",
        icon: "good-tools",
        color: "#7d7d7d"
      }
    ]);

    expect(migrateHorseshoeCategory()).toBe(true);
    expect(getGoods()[0].warEconomyType).toBe("essential");
    expect(getGoods()[0].tags).toEqual(["utilities"]);
    expect(migrateHorseshoeCategory()).toBe(false);
  });

  it("exposes coastal and nearshore habitat predicates to Goods distributions", () => {
    worldContext.pack.cells.coastalHabitat = Uint8Array.from([getCoastalHabitatCode("tidalFlat"), 0, 0, 0]);
    worldContext.pack.cells.nearshoreHabitat = Uint8Array.from([0, 0, getNearshoreHabitatCode("coralReef"), 0]);

    const tidalFlatMethods = goodsModule.getMethods(0);
    const coralReefMethods = goodsModule.getMethods(2);

    expect(tidalFlatMethods.coastalHabitat("tidalFlat")).toBe(true);
    expect(tidalFlatMethods.nearshoreHabitat("coralReef")).toBe(false);
    expect(coralReefMethods.nearshoreHabitat("coralReef")).toBe(true);
  });

  it("replaces the generic Ships Good with sea-only ship-class Goods", () => {
    goodsModule.restoreDefaults();

    expect(getGoods().find(good => good.name === "Ships")).toBeUndefined();
    expect(
      ["Sloop", "Caravel", "Galleon"].map(name => {
        const good = getGoods().find(candidate => candidate.name === name);
        return { name, value: good?.value, seaOnly: good?.seaOnly, recipes: good?.recipes, trade: good?.trade };
      })
    ).toEqual([
      { name: "Sloop", value: 108, seaOnly: true, recipes: undefined, trade: expect.any(Object) },
      { name: "Caravel", value: 215, seaOnly: true, recipes: undefined, trade: expect.any(Object) },
      { name: "Galleon", value: 1079, seaOnly: true, recipes: undefined, trade: expect.any(Object) }
    ]);
  });

  it("brings a saved catalogue's ships and sails to their materials and shipwrights (ship-value.md §6.6)", () => {
    goodsModule.restoreDefaults();
    const saved = getGoods().filter(good => good.name !== "Nails");
    const sails = saved.find(good => good.name === "Sails")!;
    const linen = saved.find(good => good.name === "Linen")!;
    const cloth = saved.find(good => good.name === "Cloth")!;
    const sloop = saved.find(good => good.name === "Sloop")!;
    const caravel = saved.find(good => good.name === "Caravel")!;
    cloth.i = 9000;
    sails.value = 50;
    sails.recipes = [{ 9000: 0.15 }, { [linen.i]: 1 }];
    sloop.value = 80;
    caravel.value = 250;
    setGoods(saved);
    setMarkets([{ i: 1, goods: { [sails.i]: { stock: 3, price: 60 } } }] as never);

    expect(migrateShipValue()).toBe(true);
    expect(getGoods().find(good => good.name === "Nails")?.i).toBeGreaterThan(9000);
    expect(sloop.value).toBe(108);
    // A value the user changed stays.
    expect(caravel.value).toBe(250);
    expect(sails.value).toBe(10);
    expect(sails.recipes).toEqual([{ 9000: 0.08 }, { [linen.i]: 1 }]);
    expect(getMarkets()[0].goods[sails.i]).toMatchObject({ stock: 15, price: 12 });
    expect(migrateShipValue()).toBe(false);
  });

  it("restores the original defaults even after the current catalogue was edited", () => {
    goodsModule.generate();
    getGoods()[0].name = "Edited Wood";

    goodsModule.restoreDefaults();

    expect(getGoods()[0].name).toBe("Wood");
  });

  it("recognises only unedited default catalogue entries", () => {
    goodsModule.restoreDefaults();
    const boots = getGoods().find(good => good.name === "Boots");
    if (!boots) throw new Error("Boots must be present in the default catalogue");

    expect(goodsModule.isUnmodifiedDefault(boots)).toBe(true);
    boots.value += 1;
    expect(goodsModule.isUnmodifiedDefault(boots)).toBe(false);
  });

  it("treats a saved good that has no trade heading as the shipped entry", () => {
    goodsModule.restoreDefaults();
    const boots = getGoods().find(good => good.name === "Boots");
    if (!boots) throw new Error("Boots must be present in the default catalogue");
    const saved = { ...boots };
    delete saved.tradeHeading;

    expect(goodsModule.isUnmodifiedDefault(saved)).toBe(true);
  });

  it("initialises the catalogue from defaults when none exists yet", () => {
    setGoods([]);
    goodsModule.generate();

    expect(getGoods().some(good => good.name === "Wood")).toBe(true);
  });

  it("does not corrupt the default template when a restored good is edited", () => {
    goodsModule.restoreDefaults();
    const wood = getGoods().find(good => good.name === "Wood")!;
    wood.name = "Edited Wood";

    goodsModule.restoreDefaults();

    expect(getGoods().find(good => good.name === "Edited Wood")).toBeUndefined();
    expect(getGoods().some(good => good.name === "Wood")).toBe(true);
  });

  it("clears a single good when it is no longer placeable", () => {
    getGoods()[0].chance = 0;
    goodsModule.regeneratePlacement(1);

    const goodIds = Array.from(getGoodCellColumn());
    expect(goodIds.some(id => id === 1)).toBe(false);
    expect(goodIds.filter(id => id === 2)).toHaveLength(2);
  });

  it("does not place Gunpowder or Artillery when the gunpowder era is disabled", () => {
    getGoods()[0].name = "Gunpowder";
    getGoods()[1].name = "Artillery";
    worldContext.options.gunpowderEraEnabled = false;

    goodsModule.generate({ randomSeed: 123 });

    expect(Array.from(getGoodCellColumn())).toEqual([0, 0, 0, 0]);
    expect(isGoodEnabled({ name: "Sulfur" })).toBe(false);
  });

  it("assigns a biome-compatible product to a newly promoted settlement without replacing a deposit", () => {
    setGoods([
      { ...getGoods()[0], i: 1, biomeOutput: { 3: 0.1 } },
      { ...getGoods()[1], i: 2, biomeOutput: { 4: 0.1 } }
    ]);
    worldContext.pack.cells.biomeCode[0] = 3;
    worldContext.pack.cells.biomeCode[1] = 4;
    setGoodCellColumn(new Uint16Array(4));
    goodsModule.sync();

    expect(goodsModule.assignBiomeProduct(0)).toBe(1);
    expect(goodsModule.assignBiomeProduct(1)).toBe(2);
    expect(Array.from(getGoodCellColumn())).toEqual([1, 2, 0, 0]);
    expect(goodsModule.assignBiomeProduct(0)).toBeNull();
  });
});
