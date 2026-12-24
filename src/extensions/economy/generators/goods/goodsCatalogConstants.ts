import {
  SHIP_CLASS_DEFINITIONS,
  SHIPBUILDING_MATERIAL_IDS,
  SHIPWRIGHT_WAGE_MULTIPLE,
  type ShipbuildingMaterialId
} from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS } from "@/simulation/marketSettings";
import type { BiomeTag } from "@/types/biome";
import { GROSS_FOOD_NEED } from "../foodConstants";
import {
  GRAPES_LOTS_PER_WINE_LOT,
  ORCHARD_FRUIT_LOTS_PER_DRINK_LOT,
  POMACE_SHARE_OF_PRESSED_GRAPE_MASS
} from "../foodLots";
import { CHARCOAL_WOOD_PER_LOT, POTASH_ASH_SACKS_PER_BARREL } from "../woodRecipeContracts";

/** Whole-kiln material contract; no independently recovered ash from carbonization. */
export const CHARCOAL_WOOD_PER_UNIT = CHARCOAL_WOOD_PER_LOT;
export const POTASH_ASH_PER_UNIT = POTASH_ASH_SACKS_PER_BARREL;
/**
 * A 50 kg sack of wood ash at 0.09 times the grain price per kilogram: Jefferson's 9 cents a bushel
 * (some 21 kg) in 1795, with wheat at about $1.33 a bushel. It was 1.5, 15 times grain
 * (docs/plan/wood-ash-potash.md §2, §3).
 */
export const ASH_SACK_VALUE = 0.012;
/**
 * A 120 L barrel of potash at 3 times the grain price per kilogram: pearl ash at £40 a ton in England
 * in 1795 (Jefferson) against wheat at 43 to 78 s a quarter, and potash at $200 to $300 a ton in the
 * United States in 1790-1804. The ash of a barrel costs a third of it, as in Jefferson's figures; the
 * rest is the leaching, the boiling and its fuel. It was 3.
 */
export const POTASH_BARREL_VALUE = 0.9;
/** Pomace a 200 L wine cask's pressing leaves. */
export const WINE_POMACE_LOTS_PER_CASK = GRAPES_LOTS_PER_WINE_LOT * POMACE_SHARE_OF_PRESSED_GRAPE_MASS;
/** A tun (1,000 L) of cider or perry uses about 1.5 t of pressed orchard fruit. */
export const ORCHARD_FRUIT_LOTS_PER_FERMENTED_CASK = ORCHARD_FRUIT_LOTS_PER_DRINK_LOT;
/** Grain in a tun (1,000 L) of ale: some 465 kg of malt, a wain (goods-physical-units.md §29). */
export const GRAIN_WAINS_PER_ALE_CASK = 1;
/** The forest-only honey of catalogues saved before docs/plan/honey-forage-lands.md. */
export const LEGACY_HONEY_FOREST_OUTPUT = 0.04;
export const LEGACY_HONEY_DISTRIBUTION = 'biomeTag("forest")';
/**
 * Honey barrels (168 kg) a month per 1,000 rural people where bees forage: about 1.5 kg a head a year with
 * the Generic culture's 1.2. Galicia kept some 366,000 hives for 1.3 million people in the 1750s (0.28 a
 * head), and a skep gave about 5.5 kg net a year (Crane; honey-forage-lands.md §2).
 */
export const HONEY_HARVEST_PER_THOUSAND = 0.6;
/**
 * A third of that in the Mediterranean scrub and on farmland without forest or grass: Roussillon kept 0.11
 * hives a head in 1856 at 4 to 8 kg, Murcia's dry lands fewer and smaller ones (Lemeunier 2011). Spanish
 * honey came from the uncultivated saltus, least of all from the irrigated huertas. A biome takes its best
 * tag, so the Mediterranean's `arable` must not stand above its `scrub`.
 */
export const HONEY_SCRUB_HARVEST_PER_THOUSAND = 0.2;
export const HONEY_OUTPUT_BY_TAG: Readonly<Partial<Record<BiomeTag, number>>> = {
  forest: HONEY_HARVEST_PER_THOUSAND,
  grassland: HONEY_HARVEST_PER_THOUSAND,
  scrub: HONEY_SCRUB_HARVEST_PER_THOUSAND,
  arable: HONEY_SCRUB_HARVEST_PER_THOUSAND
};
/**
 * A 168 kg barrel at 3.9 times the grain price per kilogram: honey at about 7d a gallon in England around
 * 1350, the price of butter, with wheat at 6s a quarter (Rogers, after Allsop and Brand Miller 1996). It was 4.
 */
export const HONEY_BARREL_VALUE = 1.5;
/**
 * Three times ale by the litre. Mead sold at 25 kopecks a bucket against beer's 8 in Vologda in
 * 1626 and 20 against 10 in Mozhaisk (Liseitsev 2020); in Lublin in 1595-1601 at 4-5 grosze a
 * garniec, against 0.67 for Krakow's ordinary beer and 1.5 for its March beer. The honey of a tun
 * costs 2.5 at its value (docs/plan/mead.md §2, §3).
 */
export const MEAD_TUN_VALUE = 4.5;
/**
 * Undyed cloth and clothes, and scarlet: materials plus labour at the 1300 wage, the cost at 85% of the value
 * (docs/plan/labor-per-good.md §10.19). Were 185, 143 and 30: the dyed ones' values less the woad, and the
 * scarlet with its kermes at about 36% (docs/plan/dyes-lead-pewter-1300.md §2.2), before the spinning was
 * counted in the cloth's labour (labor-per-good.md §10.1).
 */
export const UNDYED_WOOL_CLOTH_VALUE = 266;
export const UNDYED_WOOL_GARMENTS_VALUE = 158;
export const SCARLET_CLOTH_VALUE = 41;
/** Pewter: a 100 kg lot of 80 kg of tin and 20 kg of lead (ingots are tonnes); model value. */
export const PEWTER_TIN_PER_LOT = 0.08;
export const PEWTER_LEAD_PER_LOT = 0.02;
export const PEWTER_LOT_VALUE = 3.7;
/** The climate-free distribution of the Dyes good that Woad, Madder and Kermes replace. */
export const LEGACY_DYES_DISTRIBUTION = "shore(-1) || minHabitability(1)";
/** 60 kg bags, model values (docs/plan/dyes-lead-pewter-1300.md §2.1). */
export const WOAD_BAG_VALUE = 4;
export const MADDER_BAG_VALUE = 7;
export const KERMES_BAG_VALUE = 60;
/** The kermes oak of the warm Mediterranean scrub and garrigue. */
export const KERMES_DISTRIBUTION = 'biomeTag("scrub") && minTemp(13)';
export const HONEY_DISTRIBUTION =
  'biomeTag("forest") || biomeTag("grassland") || biomeTag("scrub") || biomeTag("arable")';
/** Clay and White sand of catalogues saved before docs/plan/cold-land-clay.md: only on warm shores and rivers. */
export const LEGACY_SHORE_DEPOSIT_DISTRIBUTION = "minTemp(8) && (shore(1) || river())";
/**
 * Clay and White sand on any shore or river but the treeless cold lands. Glacial and river clays fired
 * the bricks and pots of Novgorod, Turku and Moscow at a mean 5 to 6 degrees; Iceland, without fit clay
 * or fuel, imported its pottery. Forest glass melted stream and lake sand with wood ash in the
 * glasshouses of the Waldviertel, the Thuringian Forest and Smaland (docs/plan/cold-land-clay.md §2).
 * Tundra, alpine tundra and glaciers are cold without forest, wetland or desert.
 */
export const SHORE_DEPOSIT_DISTRIBUTION =
  '(shore(1) || river()) && !(biomeTag("cold") && !biomeTag("forest", "wetland", "desert"))';
export const SHORE_DEPOSIT_GOODS: readonly string[] = ["Clay", "White sand"];
/**
 * Barilla, the ash of the saltworts (Salsola, Halogeton, Salicornia) burned on warm salt shores: the
 * Levant's and Egypt's ash that Murano melted from 1255, and Alicante's and Cartagena's that Spain
 * shipped to Italy and the north. Narbonne's Salicornia, at about 14 degrees, was the coolest shore
 * of the trade (docs/plan/barilla.md §2).
 */
export const BARILLA_DISTRIBUTION =
  'minTemp(14) && (coastalHabitat("tidalFlat", "coastalDune") || shore(1) && biomeTag("dry", "desert", "scrub"))';
/**
 * A 120 L barrel of barilla at half potash's price per kilogram (provisional): kelp sold at about
 * £8 a ton in the 1770s and barilla, with twice its alkali, was dearer still; pearl ash was £40
 * (docs/plan/barilla.md §2.3).
 */
export const BARILLA_BARREL_VALUE = 0.45;
/**
 * Barilla for a wain of glass: the alkali of the potash recipe's half barrel. Barilla held about 20%
 * alkali against potash's 65% (Barker 1977), so 0.5 x 65 / 20 = 1.6 barrels.
 */
export const BARILLA_BARRELS_PER_GLASS_LOT = 1.6;
/**
 * Hard soap of the oil and soda countries for a 120 kg barrel of soap. Marseille boiled a charge of
 * about 315 livres of oil with 200 livres of Alicante soda (Encyclopedie, "Savon"), and the edict of
 * 1688 asked five livres of soap from three of oil: 72 kg of oil (0.65 barrel) and 46 kg of barilla
 * (0.38 barrel) to the barrel (docs/plan/barilla-soap.md).
 */
export const SOAP_OIL_BARRELS_PER_BARILLA_SOAP = 0.65;
export const BARILLA_BARRELS_PER_SOAP = 0.38;
/**
 * The same soap from the soda of the alkali works, as Marseille boiled it after the barilla: the
 * 14 kg of soda in 46 kg of barilla, about an eighth of a 120 kg barrel (glass takes a barrel of soda
 * ash for 3.2 of barilla).
 */
export const SODA_ASH_BARRELS_PER_CASTILE_SOAP = 0.12;
/**
 * A 120 kg barrel of soft soap at c.1300 English prices: under 1d the pound in nine entries of 1282-97,
 * mostly Kent (Rogers, *History of Agriculture and Prices* i, p.467), about 8 kg of wheat a kilogram at
 * 0.265 d/kg, so 120 x 8 / 465 = 2.06 (docs/plan/soap-value-1300.md §2).
 */
export const SOFT_SOAP_VALUE = 2;
/**
 * Tallow and lye in a barrel of soft soap. The soft soap of potash holds much water, so about 45% of
 * it is fat: 54 kg, half a 108 kg barrel of tallow (a model value). The lye is in the same ratio to the
 * fat as before, 0.3 barrel of potash or 0.15 of caustic soda to a barrel of tallow, the caustic
 * soda trimmed to the alkali the fat takes (docs/plan/soap-value-1300.md §3).
 */
export const TALLOW_BARRELS_PER_SOFT_SOAP = 0.5;
export const POTASH_BARRELS_PER_SOFT_SOAP = 0.15;
export const CAUSTIC_SODA_BARRELS_PER_SOFT_SOAP = 0.06;
/**
 * The white hard soap of olive oil and soda is worth twice the black soft soap of potash: a livre of
 * white soap 2.5 sols and of black soap 1.25 sols in Saintonge about 1778 (docs/plan/castile-soap.md
 * §2), twice SOFT_SOAP_VALUE (docs/plan/soap-value-1300.md §3). It falls in the fine luxury tier,
 * which buys it apart from Soap.
 */
export const CASTILE_SOAP_VALUE = 4;
/** Pressed grape pomace in one 200 L cask of pomace wine: 120 kg, a tenth of a lot, with water (§29). */
export const POMACE_LOTS_PER_POMACE_WINE_CASK = 0.12;

/** Ink in a book or an artwork: the half litre it took of the 1 L bottle, in 120 L barrels. */
export const INK_BARRELS_PER_BOOK = 0.5 / 120;

/** Value of a 200 kg Peat bale: Wood's value (1 per 6,500 kg pile) for the same heat. */
export const PEAT_BALE_VALUE = 0.03;
export const LEGACY_PEAT_BALE_VALUE = 2;
/** Salt's base value per 60 kg bag before and after docs/plan/salt-untaxed-value.md (0.08 was its first V1 step). */
export const TAXED_SALT_BAG_VALUES: readonly number[] = [0.45, 0.08];
export const UNTAXED_SALT_BAG_VALUE = 0.04;

/** Value of a wain of fresh Meat: 2.5 times grain's value per kilogram. */
export const MEAT_WAIN_VALUE = 2.5;

/**
 * Hemp cordage is tarred (docs/plan/town-demand-coverage.md §7): the yarn is drawn through hot tar
 * and keeps about a quarter of its weight of it (Encyclopaedia Britannica 1902, "Rope"). A 450 kg
 * coil is then 360 kg of hemp (0.8 of a 465 kg wain, with the spinning waste) and 90 kg of tar
 * (0.6 of a 144 kg barrel). The coil is the ships' cordage, so the reed recipe takes the same tar:
 * untarred, it was the cheaper way and the towns made all their rope of reeds.
 */
export const ROPE_HEMP_PER_COIL = 0.8;
export const ROPE_TAR_PER_COIL = 0.6;
/** A 465 kg wain of Hemp in 25 kg bundles of Reeds. */
export const REED_BUNDLES_PER_HEMP_WAIN = 200 / 0.43 / 25;
/**
 * The reed coil takes the same weight of fibre as the hemp one: 0.8 of a wain, about 15 bundles.
 * One bundle (25 kg) for a 450 kg coil was safe only while a bundle cost as much as a wain of Hemp;
 * at the 0.05 bundle value the towns made their rope of it again (docs/analytics/lime-fuel-prices-1300-20261220.md).
 */
export const ROPE_REEDS_PER_COIL = ROPE_HEMP_PER_COIL * REED_BUNDLES_PER_HEMP_WAIN;
/** The coil's value: its hemp and tar (0.8 + 3) and the spinning the untarred coil paid (2). */
export const TARRED_ROPE_VALUE = 6;
export const WOOD_PILE_VALUE = 1;
export const NAILS_KEG_VALUE = 3;
export const TAR_BARREL_VALUE = 5;
/** A 200 kg set of sailcloth: a bale of linen and a month of the sailmaker's work at 85% of value (ship-value.md §6.3). */
export const SAILS_SET_VALUE = 10;
/** The ship goods' values before docs/plan/ship-value.md, eight a build point. */
export const LEGACY_SHIP_GOOD_VALUES: Readonly<Record<string, number>> = { Sloop: 80, Caravel: 200, Galleon: 480 };
export const LEGACY_SAILS_SET_VALUE = 50;
/** One ton of sails before ship-value.md §6.3, in 200 kg sets. */
export const SAILS_SETS_PER_LEGACY_SET = 5;
export const SAILS_CLOTH_LOTS_PER_SET = 0.08;
/**
 * The yards' materials at their catalogue values. The goods below take these same constants, so a
 * ship's value cannot drift from the values of what she is built of.
 */
export const SHIPBUILDING_MATERIAL_VALUES: Readonly<Record<ShipbuildingMaterialId, number>> = {
  Wood: WOOD_PILE_VALUE,
  Nails: NAILS_KEG_VALUE,
  Ropes: TARRED_ROPE_VALUE,
  Sails: SAILS_SET_VALUE,
  Tar: TAR_BARREL_VALUE
};
const shipClassById = new Map(SHIP_CLASS_DEFINITIONS.map(shipClass => [shipClass.id, shipClass]));
/**
 * A ship good's value: her materials at their catalogue values and her shipwrights at the town
 * wage of the 1300 default (multiple 5 of the staple, worth 1) times SHIPWRIGHT_WAGE_MULTIPLE, at
 * 85% of value (docs/plan/ship-value.md §6.1, wage-multiple-1300.md §4).
 */
export const shipGoodValue = (shipClassId: string): number => {
  const shipClass = shipClassById.get(shipClassId);
  if (!shipClass) throw new Error(`Unknown ship class: ${shipClassId}`);
  const materials = SHIPBUILDING_MATERIAL_IDS.reduce(
    (sum, material) => sum + shipClass.materials[material] * SHIPBUILDING_MATERIAL_VALUES[material],
    0
  );
  const townWagePerPersonMonth = (DEFAULT_MARKET_SETTINGS.wageSubsistenceMultiple * GROSS_FOOD_NEED) / 12;
  const wages = shipClass.shipwrightPersonMonths * townWagePerPersonMonth * SHIPWRIGHT_WAGE_MULTIPLE;
  return Math.round((materials + wages) / 0.85);
};
/**
 * The Steamship keeps her former value: the yard builds her of the sailing hulls' materials, and a
 * sailing hull's bill does not price a 1,000 t iron steamer (ship-value.md §6.7).
 */
export const STEAMSHIP_VALUE = 640;
export const LEGACY_ROPE_VALUE = 3;
