/** Kilograms in a barrel of Gunpowder (120 L at 0.9 kg/L, goodMeasureCatalog.ts). */
export const GUNPOWDER_BARREL_KG = 108;
const TONNE_KG = 1000;
const CHARCOAL_SACK_KG = 50;

/**
 * A barrel's 75% Saltpeter, 10% Sulfur and 15% Charcoal by weight, in their own units: tonnes of Saltpeter and Sulfur,
 * 50 kg sacks of Charcoal (docs/plan/charcoal-value-1300.md §2.3.5, Decision 20A). The recipe took 0.75, 0.1 and 0.15,
 * the shares themselves: seven times the barrel's weight in Saltpeter and half its Charcoal.
 */
export const GUNPOWDER_SALTPETER_PER_BARREL = (GUNPOWDER_BARREL_KG * 0.75) / TONNE_KG;
export const GUNPOWDER_SULFUR_PER_BARREL = (GUNPOWDER_BARREL_KG * 0.1) / TONNE_KG;
export const GUNPOWDER_CHARCOAL_PER_BARREL = (GUNPOWDER_BARREL_KG * 0.15) / CHARCOAL_SACK_KG;
