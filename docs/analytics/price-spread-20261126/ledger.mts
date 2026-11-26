/**
 * Per market at a checkpoint: last 12 months' offers, normal annual offer, harvest coverage, stock,
 * annual demand and grain price (docs/plan/staple-price-harvest-coverage.md §9).
 *
 *   npx tsx docs/analytics/price-spread-20261126/ledger.mts <checkpoint.fmg> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as agriculture from "../../../src/extensions/economy/context/agriculture";
import { getMarketCellColumn } from "../../../src/extensions/economy/context/cellTables";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getHarvestCoverage } from "../../../src/extensions/economy/generators/foodLedgerConsumption";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
await host.prepare();
setMarketSettings(settings);
const staple = getGoods().find(g => g.name === "Grain" && g.tags?.includes("stapleFood"))?.i ?? -1;
// Each market's field harvest this year at normal weather and with the year's weather, and the farm larders.
const { pack } = getWorldContext();
const column = getMarketCellColumn();
const [pot, able, done, labour, h, larder] = [
  agriculture.getFoodPotential(),
  agriculture.getCultivableArea(),
  agriculture.getCultivatedArea(),
  agriculture.getCropLaborCoverage(),
  agriculture.getHarvestWeatherFactor(),
  agriculture.getRuralHouseholdFoodStock()
];
const fields = new Map<number, [number, number, number]>();
for (const c of pack.cells.i) {
  if (pack.cells.h[c] < 20) continue;
  const land = able[c] > 0 ? Math.min(1, done[c] / able[c]) : 0;
  const normal = (pot[c] ?? 0) * land * Math.min(1, labour[c] ?? 1);
  const f = fields.get(column[c]) ?? [0, 0, 0];
  f[0] += normal;
  f[1] += normal * (h.length === pack.cells.i.length ? h[c] : 1);
  f[2] += larder[c] ?? 0;
  fields.set(column[c], f);
}
const out: Record<number, Record<string, number | number[]>> = {};
for (const m of getMarkets()) {
  const l = m?.foodLedger;
  if (!m?.i || !l) continue;
  const offers = l.offeredIntakeByMonth ?? [];
  const year = offers.reduce((s, o) => s + Math.max(0, o), 0);
  out[m.i] = {
    yearOffers: Math.round(year),
    // Before the fix (staple-price-harvest-coverage.md §9) the offers' normal; after it (§10) the field harvest.
    normal: Math.round((l as { normalAnnualOffer?: number }).normalAnnualOffer ?? 0),
    coverage: Math.round((getHarvestCoverage(l) ?? ((l as { normalAnnualOffer?: number }).normalAnnualOffer ? year / (l as { normalAnnualOffer?: number }).normalAnnualOffer! : 0)) * 1000) / 1000,
    stock: Math.round(l.foodStockAge0 + l.foodStockAge1 + l.foodStockAge2 + (l.foodStockAge3 ?? 0)),
    urbanNeed: Math.round(l.urbanNeed),
    ruralNeed: Math.round(l.ruralNeed),
    ruralMarketDraw: Math.round(l.ruralMarketDraw ?? 0),
    brewing: Math.round(l.brewingGrainDemand ?? 0),
    price: m.goods?.[staple]?.price ?? 0,
    normalHarvest: Math.round(fields.get(m.i)?.[0] ?? 0),
    weatherHarvest: Math.round(fields.get(m.i)?.[1] ?? 0),
    larders: Math.round(fields.get(m.i)?.[2] ?? 0),
    barn: Math.round(Object.values(l.parishGrainStore ?? {}).reduce((a, b) => a + b, 0)),
    titheYear: Math.round((l.parishTitheByMonth ?? []).reduce((a, b) => a + b, 0)),
    offers: offers.map(o => Math.round(o))
  };
}
writeFileSync(output, JSON.stringify(out));
process.exit(0);
