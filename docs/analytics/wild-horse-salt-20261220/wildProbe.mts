// Wild horses against domestic horses and salt (docs/plan/livestock-salt-shortage.md §10). Each month: by biome group, the
// wild Game heads, the wild horses (Game x WILD_HORSE_SHARE_OF_GAME_BY_TAG, best tag), the domestic horses (young as
// one), the land area, the horses' salt need and deficit, and the cells where the domestic herd sits below its pasture
// target (the capture condition). Each year: the capture record (getLastWildCaptureRecord), by biome group as well.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getOrCreateFaunaStockTable, getOrCreateLivestockFeedTable } from "../../../src/extensions/economy/context/cellTables";
import { getApi, getGoods, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { calculatePhysicalAreaHectares } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import {
  getDomesticatedCarryingCapacity,
  getLastWildCaptureRecord,
  getWildCarryingCapacity,
  WILD_HORSE_SHARE_OF_GAME_BY_TAG
} from "../../../src/extensions/economy/generators/faunaPopulation";
import { getCellLivestockSodium } from "../../../src/extensions/economy/generators/livestockSodium";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
const total = (c: any) => (c ? Math.max(0, c.young) + Math.max(0, c.breeding) + Math.max(0, c.old) : 0);
const r = (v: number) => Math.round(v);
let lastCaptureYear: number | undefined;
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const cells = world.pack.cells;
  const fauna = getOrCreateFaunaStockTable() ?? {};
  const feed = getOrCreateLivestockFeedTable() ?? {};
  const horses = getGoods().find(g => g.name === "Horses");
  const groups: Record<string, any> = {};
  for (const id of cells.i) {
    if ((cells.h[id] ?? 0) < 20) continue;
    const biome = cells.biomeCode[id] ?? 0;
    const tags: string[] = world.biomesData.tags?.[biome] ?? [];
    const share = tags.reduce((m, t) => Math.max(m, (WILD_HORSE_SHARE_OF_GAME_BY_TAG as any)[t] ?? 0), 0);
    const key = world.biomesData.name?.[biome] ?? String(biome);
    const g = (groups[key] ??= {
      cells: 0, areaKm2: 0, game: 0, gameCap: 0, wildHorses: 0, horses: 0, horseTarget: 0,
      belowTargetCells: 0, horseNeedKg: 0, horseDeficitKg: 0, horseGrassNaKg: 0, horseLickNaKg: 0
    });
    g.cells++;
    g.areaKm2 += calculatePhysicalAreaHectares(world, id) / 100;
    const game = total(fauna[`${id}:Game`]);
    g.game += game;
    g.gameCap += getWildCarryingCapacity(id);
    g.wildHorses += game * share;
    const herd = total(fauna[`${id}:Horses`]);
    g.horses += herd;
    if (horses && herd > 0) {
      const target = getDomesticatedCarryingCapacity(id, horses, 0);
      g.horseTarget += target;
      if (target > herd) g.belowTargetCells++;
    }
    g.horseNeedKg += feed[id]?.saltNeedKg?.Horses ?? 0;
    g.horseDeficitKg += feed[id]?.saltDeficitKg?.Horses ?? 0;
    if (month % 12 === 1) {
      const na = getCellLivestockSodium(id) as any;
      g.horseGrassNaKg += na?.bySpecies?.Horses?.grassKg ?? na?.grassKg?.Horses ?? 0;
      g.horseLickNaKg += na?.bySpecies?.Horses?.lickKg ?? na?.lickKg?.Horses ?? 0;
    }
  }
  const capture = getLastWildCaptureRecord();
  const newCapture = capture && capture.year !== lastCaptureYear ? capture : null;
  if (newCapture) lastCaptureYear = newCapture.year;
  const context = getApi().simulationContext as any;
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendar: `${context?.currentYear}-${context?.currentMonth}`,
      capture: newCapture,
      groups: Object.fromEntries(
        Object.entries(groups).map(([k, g]) => [k, Object.fromEntries(Object.entries(g).map(([f, v]) => [f, r(v as number)]))])
      )
    })}\n`
  );
  console.error(`[wild] month ${month}`);
}
process.exit(0);
