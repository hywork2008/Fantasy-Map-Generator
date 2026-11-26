/**
 * Why merchant grain trade (grainArbitrage.ts) does or does not ship at a checkpoint: for each market
 * pair with a dearer importer, the stage that stops it (no quote, known gap, sellable grain, purse)
 * and the numbers behind it.
 *
 *   npx tsx docs/analytics/grain-integration-20261126/arb.mts <checkpoint.fmg> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getExportCropGoodId, getSecurityRisk } from "../../../src/extensions/economy/generators/foodImportNetwork";
import { foodDeliveredShare } from "../../../src/extensions/economy/generators/foodCoLoad";
import { forecastStaplePrice } from "../../../src/extensions/economy/generators/foodLedgerConsumption";
import { getImporterPurchaseRoom } from "../../../src/extensions/economy/generators/merchantTradeCapital";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { housesPresentIn } from "../../../src/extensions/economy/generators/merchantIntelligence";
import { explainMarketTradeRefusal, isMarketTradePermitted } from "../../../src/extensions/economy/generators/merchantOrganizations";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
await host.prepare();
setMarketSettings(settings);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const goods = new Map(getGoods().map(g => [g.i, g]));
const staple = getGoods().find(g => g.tags?.includes("stapleFood"))!;
const markets = getMarkets().filter(m => m?.i && m.foodLedger?.staplePriceTerms);
const stock = (l: any) => l.foodStockAge0 + l.foodStockAge1 + l.foodStockAge2 + (l.foodStockAge3 ?? 0);
const info = markets.map(m => {
  const l = m.foodLedger!;
  return {
    i: m.i,
    price: r3(forecastStaplePrice(l, 0) ?? 0),
    stock: Math.round(stock(l)),
    exportable: Math.round(l.exportable),
    sellable: Math.round(Math.max(0, stock(l) - (l.exportReserve ?? 0) - (l.brewingReserve ?? 0))),
    exportReserve: Math.round(l.exportReserve ?? 0),
    brewingReserve: Math.round(l.brewingReserve ?? 0),
    purse: Math.round(m.marketTreasury?.balance ?? 0),
    yearNeed: Math.round(l.staplePriceTerms!.yearSupplyNeed)
  };
});
const stages: Record<string, number> = {};
const room = getImporterPurchaseRoom();
const pairs: Record<string, number | string>[] = [];
for (const e of markets) {
  const cargo = goods.get(getExportCropGoodId(e) ?? -1);
  const ep = forecastStaplePrice(e.foodLedger!, 0) ?? 0;
  for (const i of markets) {
    if (i.i === e.i) continue;
    const ip = forecastStaplePrice(i.foodLedger!, 0) ?? 0;
    if (!(ip > ep)) continue;
    let stage = "ok";
    const row: Record<string, number | string> = { from: e.i, to: i.i, ep: r3(ep), ip: r3(ip) };
    if (!cargo) stage = "noCargo";
    else {
      const q = Markets.getGrainTradeQuote(e, i, cargo, staple, ep, ip);
      if (!q) {
        const route = (Markets as any).getCachedMarketTradeRoutes()[e.i]?.[i.i];
        if (!route || !Number.isFinite(route.durationDays)) stage = "noRoute";
        else {
          row.days = r3(route.durationDays);
          if (!isMarketTradePermitted(e, i, route.durationDays, { grain: true }))
            stage = `refused:${explainMarketTradeRefusal(e, i, route.durationDays, { grain: true })}`;
          else stage = housesPresentIn(e.i, i.i).length ? "noLetters" : "noHouse";
        }
      }
      else {
        const share = foodDeliveredShare(q.durationDays) * (1 - getSecurityRisk(i, q.durationDays));
        Object.assign(row, { days: r3(q.durationDays), cost: r3(q.costPerUnit), share: r3(share), kep: r3(q.knownExporterPrice), kip: r3(q.knownImporterPrice) });
        const gap = q.knownImporterPrice * share - q.knownExporterPrice - q.costPerUnit;
        row.gap = r3(gap);
        if (!(gap > 0)) stage = "knownGap";
        else {
          // What binds a shipment: the exporter's sellable grain, the buyer's room, or the gap closing.
          const l = e.foodLedger!;
          const sellable = Math.max(0, stock(l) - (l.exportReserve ?? 0) - (l.brewingReserve ?? 0));
          const landed = ep + q.costPerUnit;
          const owed = Object.values(i.marketTreasury?.tradePayables ?? {}).reduce((sum, v) => sum + Math.max(0, v), 0);
          const lend = Math.min(
            Math.max(0, (getMarketSettings().grainMerchantCreditMonths * i.foodLedger!.staplePriceTerms!.yearSupplyNeed * ip) / 12 - owed),
            Math.max(0, e.marketTreasury?.balance ?? 0)
          );
          const afford = (Math.max(0, room.get(i.i) ?? 0) + (getMarketSettings().grainTradeFinance === "merchants" ? lend : 0)) / landed;
          Object.assign(row, { owed: Math.round(owed), lenderCash: Math.round(e.marketTreasury?.balance ?? 0), lend: Math.round(lend) });
          const gapAfter = (u: number) =>
            (forecastStaplePrice(i.foodLedger!, u * share) ?? 0) * share - (forecastStaplePrice(l, -u) ?? 0) - q.costPerUnit;
          let lo = 0;
          let hi = 1e7;
          for (let k = 0; k < 60; k++) {
            const mid = (lo + hi) / 2;
            if (gapAfter(mid) > 0) lo = mid;
            else hi = mid;
          }
          Object.assign(row, {
            sellable: Math.round(sellable),
            exportable: Math.round(l.exportable),
            afford: Math.round(afford),
            closeAt: Math.round(lo),
            importerHarvest: Math.round(i.foodLedger!.staplePriceTerms!.yearSupplyNeed)
          });
          row.binds = lo <= Math.min(sellable, afford, l.exportable) ? "gap" : Math.min(sellable, l.exportable) <= afford ? "sellable" : "room";
        }
      }
    }
    row.stage = stage;
    stages[stage] = (stages[stage] ?? 0) + 1;
    pairs.push(row);
  }
}
console.log(stages);
const binds: Record<string, number> = {};
for (const p of pairs) if (p.binds) binds[p.binds as string] = (binds[p.binds as string] ?? 0) + 1;
console.log(binds);
writeFileSync(output, JSON.stringify({ input, stages, markets: info, pairs }, null, 1));
process.exit(0);
