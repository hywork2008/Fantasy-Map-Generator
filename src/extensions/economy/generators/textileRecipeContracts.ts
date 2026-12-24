/** Textile material contracts. Yields and quality premiums are explicit model choices (§38–§39). */
import { WAIN_KG } from "./goodMeasureCatalog";

/**
 * Wool lots (1.5 t of greasy fleece) for a 4 t lot of ordinary wool cloth: 1.5 kg of wool a kilogram
 * of cloth. The mid-16th-century standard broadcloth took 84 lb of wool for 64 lb (1.31; Oldland,
 * after Tawney & Power); medieval greasy fleece lost more in scouring. Was 6 lots (2.25 kg/kg), a model
 * value that made home clothing need about three times England's c.1300 home clip
 * (docs/analytics/wool-sources-20261117.md).
 */
export const WOOL_LOTS_PER_CLOTH = (4000 * 1.5) / 1500;
export const LEGACY_WOOL_LOTS_PER_CLOTH = 6;
export const HEMP_LOTS_PER_CLOTH = 4000 / 0.8 / WAIN_KG;
export const COTTON_LOTS_PER_CLOTH = 4000 / 0.8 / 200;
/**
 * Wool cloth in one ordinary wardrobe (tunic, hood and hose), kg: the cloth of a tunic, 2.25-2.5 yards (Dyer
 * 1989), at the c.1300 standard broadcloth's 38 lb for 24 by 1 3/4 yards (Oldland), about 0.72 kg a yard. At
 * the wardrobes a person wears out (woolWardrobesPerAdultYear) it gives England's home wool cloth of
 * 1311-15, about 0.6 kg a person with the blankets (docs/plan/labor-per-good.md §10.15). Was 4 kg, which put
 * the homes' wool need above the clip. Lighter, not fewer: several layers and a change of clothes.
 */
export const WOOL_WARDROBE_KG = 1.6;
/** The 4 kg wardrobe of saves made before §10.15, for their migration. */
export const LEGACY_WOOL_WARDROBE_KG = 4;
const clothLotsPerWardrobe = (kg: number) => (kg * 1000) / 0.9 / 4000;
export const CLOTH_LOTS_PER_GARMENT = clothLotsPerWardrobe(WOOL_WARDROBE_KG);
export const CLOTH_LOTS_PER_FUR_GARMENT = clothLotsPerWardrobe(WOOL_WARDROBE_KG) - 15 / 4000;
export const LEGACY_CLOTH_LOTS_PER_GARMENT = clothLotsPerWardrobe(LEGACY_WOOL_WARDROBE_KG);
export const LEGACY_CLOTH_LOTS_PER_FUR_GARMENT = clothLotsPerWardrobe(LEGACY_WOOL_WARDROBE_KG) - 15 / 4000;
export const LINEN_BALES_PER_GARMENT = 12;
export const WOOL_CLOTH_LOTS_PER_BLANKET_LOT = 250 / 0.95 / 4000;
/**
 * Dye for wool cloth: a tenth of the cloth's weight, the low end of the madder recipes (docs/plan/
 * dyes-lead-pewter-1300.md §2.2). 60 kg bags: 6.7 for a 4 t bolt, a third of a bag for a 200 kg bale.
 * Model values, editable in the Goods editor.
 */
export const WOOL_CLOTH_DYE_SHARE = 0.1;
export const DYE_BAGS_PER_WOOL_CLOTH = (4000 * WOOL_CLOTH_DYE_SHARE) / 60;
export const DYE_BAGS_PER_FINE_WOOL_CLOTH = (200 * WOOL_CLOTH_DYE_SHARE) / 60;
/** Kermes for a bale of scarlet: the grain at about 36% of the scarlet's value (Munro; model value). */
export const KERMES_BAGS_PER_SCARLET_CLOTH = 0.18;
export const UNDYED_WOOL_GARMENTS = "Undyed Wool Garments";
export const HOUSEHOLD_GARMENT_NAMES: ReadonlySet<string> = new Set([
  "Garments",
  "Linen Garments",
  "Ramie Garments",
  "Wool Garments",
  UNDYED_WOOL_GARMENTS
]);
export const TEXTILE_RECIPES: Readonly<Record<string, Record<string, number>[]>> = {
  Cloth: [
    { Wool: WOOL_LOTS_PER_CLOTH },
    { Hemp: HEMP_LOTS_PER_CLOTH },
    { Cotton: COTTON_LOTS_PER_CLOTH },
    { Wool: WOOL_LOTS_PER_CLOTH, "Synthetic Dye": 0.1 }
  ],
  Garments: [
    { Cloth: CLOTH_LOTS_PER_GARMENT },
    { Cloth: CLOTH_LOTS_PER_FUR_GARMENT, Furs: 1 },
    { Cloth: CLOTH_LOTS_PER_GARMENT, "Synthetic Dye": 0.15 }
  ],
  Linen: [{ Flax: 10 }],
  "Linen Garments": [{ Linen: LINEN_BALES_PER_GARMENT }],
  "Ramie Cloth": [{ Ramie: 10 }],
  "Ramie Garments": [{ "Ramie Cloth": LINEN_BALES_PER_GARMENT }],
  "Wool Cloth": [
    { Wool: WOOL_LOTS_PER_CLOTH, Woad: DYE_BAGS_PER_WOOL_CLOTH },
    { Wool: WOOL_LOTS_PER_CLOTH, Madder: DYE_BAGS_PER_WOOL_CLOTH }
  ],
  "Undyed Wool Cloth": [{ Wool: WOOL_LOTS_PER_CLOTH }],
  "Wool Blankets": [{ "Undyed Wool Cloth": WOOL_CLOTH_LOTS_PER_BLANKET_LOT }],
  "Wool Garments": [{ "Wool Cloth": CLOTH_LOTS_PER_GARMENT }],
  [UNDYED_WOOL_GARMENTS]: [{ "Undyed Wool Cloth": CLOTH_LOTS_PER_GARMENT }],
  "Fine Wool Cloth": [
    { Wool: 0.3, Woad: DYE_BAGS_PER_FINE_WOOL_CLOTH },
    { Wool: 0.3, Madder: DYE_BAGS_PER_FINE_WOOL_CLOTH }
  ],
  // Grained in kermes over a woad ground: the woad is in the fine cloth it is made from.
  "Scarlet Cloth": [{ "Fine Wool Cloth": 1, Kermes: KERMES_BAGS_PER_SCARLET_CLOTH }],
  "Fine Wool Garments": [{ "Fine Wool Cloth": 1 }]
};

/** Productivity changes work time, never the amount of fabric obtained from fibre. */
export function hasPhysicalTextileRecipe(name: string): boolean {
  return Object.hasOwn(TEXTILE_RECIPES, name);
}
