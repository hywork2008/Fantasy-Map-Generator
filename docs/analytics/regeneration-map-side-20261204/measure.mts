/**
 * Stage 4 of docs/plan/economy/regeneration-balance.md: the map-side regenerations of Tools (Burgs, Population,
 * States, ...) on a running world, held to the §4.1 check. Generates a small map, advances it, then for each target
 * reads the balance, presses the Tools button, reads again and advances a month before the next target.
 * Run from the repository root: npx tsx docs/analytics/regeneration-map-side-20261204/measure.mts <out.jsonl> [seed]
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { startDevServer } from "../../../scripts/lib/viteDevServer.mjs";

const OUT = process.argv[2];
const SEED = process.argv[3] ?? "424242";
const EXT = ["characters", "economy", "nobility", "shipbuilding"];
const TARGETS = (
  process.env.TARGETS ??
  "Rivers,Routes,Cultures,Religions,Provinces,Military,Population,States,Burgs,SettlementPattern"
).split(",");
writeFileSync(OUT, "");
const server = await startDevServer();
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript("globalThis.__name = globalThis.__name || (fn => fn);");
  await ctx.addInitScript(ids => {
    if (sessionStorage.getItem("zz")) return;
    sessionStorage.setItem("zz", "1");
    localStorage.clear();
    for (const [k, v] of Object.entries({
      culturesSet: "european",
      mapScope: "province",
      mapScopeCells: "1500",
      initialSettlementPattern: "standard",
      "fmg-extensions": JSON.stringify({
        state: { enabledExtensions: Object.fromEntries(ids.map((i: string) => [i, true])) },
        version: 0
      })
    }))
      localStorage.setItem(k, v);
    document.addEventListener("fmg:map-ready-tasks-completed", () => {
      (window as any).__r = ((window as any).__r ?? 0) + 1;
    });
  }, EXT);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    if (m.type() === "error") errors.push(m.text().slice(0, 300));
  });
  await page.goto(`${server.url}?seed=${SEED}&width=1280&height=800`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.evaluate(() => {
    const poll = () => {
      const b = [...document.querySelectorAll("button")].find(
        b => b.textContent === "Generate entire map"
      ) as HTMLButtonElement;
      if (b && !b.disabled) b.click();
      else if (!(window as any).fmg?.world?.mapId) setTimeout(poll, 50);
    };
    poll();
  });
  await page.waitForFunction(() => ((window as any).__r ?? 0) >= 1, undefined, { timeout: 300000 });
  await page.evaluate(async () => {
    const { useUiPreferencesState } = await import(/* @vite-ignore */ "/Fantasy-Map-Generator/store/uiPreferencesState.ts");
    useUiPreferencesState.getState().setDontAskRegenerateFeature(true);
  });

  const read = () =>
    page.evaluate(async () => {
      const E = "/Fantasy-Map-Generator/extensions/";
      const { readRegenerationBalance } = await import(/* @vite-ignore */ E + "economy/generators/regenerationBalance.ts");
      const { getShipbuildingRuntimeState } = await import(/* @vite-ignore */ E + "shipbuilding/shipbuildingContext.ts");
      const { getMarkets } = await import(/* @vite-ignore */ E + "economy/economyContext.ts");
      const pack = (window as any).fmg.world.pack ?? (window as any).pack;
      const balance = readRegenerationBalance({
        merchantHullOrderMarketIds: Object.keys(getShipbuildingRuntimeState().merchantHullOrders ?? {}).map(Number)
      });
      const burgs = pack.burgs.filter((b: any) => b?.i && !b.removed);
      const states = pack.states.filter((s: any) => s?.i && !s.removed);
      return {
        balance,
        world: {
          burgs: burgs.length,
          states: states.length,
          markets: getMarkets().length,
          urbanPopulation: burgs.reduce((n: number, b: any) => n + (b.population ?? 0), 0),
          ruralPopulation: Array.from(pack.cells.pop as ArrayLike<number>).reduce((n, p) => n + (p || 0), 0),
          burgIds: burgs.map((b: any) => b.i).join(","),
          stateIds: states.map((s: any) => s.i).join(",")
        }
      };
    });
  const compare = (before: unknown, after: unknown) =>
    page.evaluate(
      async ([b, a]) => {
        const { compareRegenerationBalance } = await import(
          /* @vite-ignore */ "/Fantasy-Map-Generator/extensions/economy/generators/regenerationBalance.ts"
        );
        return compareRegenerationBalance(b, a);
      },
      [before, after]
    );
  const advance = (y: number, m: number, d: number) =>
    page.evaluate(([y, m, d]) => (window as any).fmg.actions.advanceTime(y, m, d), [y, m, d]);
  const press = (action: string) =>
    page.evaluate(a => {
      document.dispatchEvent(new CustomEvent("react-tool-action", { detail: { action: a } }));
    }, action);

  await advance(0, 2, 0);
  await page.waitForTimeout(1500);
  for (const target of TARGETS) {
    const before = await read();
    const self = await compare(before.balance, before.balance);
    const errorsBefore = errors.length;
    const readyBefore = await page.evaluate(() => (window as any).__r ?? 0);
    await press(`regenerate${target}`);
    await page.waitForTimeout(5000);
    const after = await read();
    const breaches = await compare(before.balance, after.balance);
    const readyAfter = await page.evaluate(() => (window as any).__r ?? 0);
    const accounts = Object.fromEntries(
      Object.keys(after.balance.accounts)
        .map(k => [k, after.balance.accounts[k] - before.balance.accounts[k]])
        .filter(([, d]) => Math.abs(d as number) > 0.01)
    );
    const row = {
      seed: SEED,
      target,
      self,
      worldBefore: before.world,
      worldAfter: after.world,
      moneyBefore: before.balance.money,
      moneyAfter: after.balance.money,
      accounts,
      accountsBefore: before.balance.accounts,
      accountsAfter: after.balance.accounts,
      breaches,
      mapReadyTasks: readyAfter - readyBefore,
      errors: errors.slice(errorsBefore)
    };
    appendFileSync(OUT, `${JSON.stringify(row)}\n`);
    console.log(
      target,
      `money ${before.balance.money.toFixed(0)} -> ${after.balance.money.toFixed(0)}`,
      `breaches ${breaches.length}`,
      `burgs ${before.world.burgs} -> ${after.world.burgs}`,
      `states ${before.world.states} -> ${after.world.states}`,
      `errors ${row.errors.length}`
    );
    await advance(0, 1, 0);
    await page.waitForTimeout(1500);
  }
  console.log("page errors", errors.length, [...new Set(errors)].slice(0, 10));
} finally {
  await browser.close();
  server.stop();
}
process.exit(0);
