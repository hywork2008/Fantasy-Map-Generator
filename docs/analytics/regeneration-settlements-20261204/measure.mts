/**
 * Stage 6 of docs/plan/economy/regeneration-balance.md (§15): Tools' Burgs, Settlement Pattern, States and Population
 * initialize the economy around them once time has started. Generates a small map (as stage 4's measure.mts), presses
 * one button before time starts (the economy must be left as it is), advances, then presses each button: reads the
 * §4.1 balance and the money ledger around the press, and the next month's settlement report residuals.
 * Run from the repository root: npx tsx docs/analytics/regeneration-settlements-20261204/measure.mts <out.jsonl> [seed]
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { startDevServer } from "../../../scripts/lib/viteDevServer.mjs";

const OUT = process.argv[2];
const SEED = process.argv[3] ?? "424242";
const EXT = ["characters", "economy", "nobility", "shipbuilding"];
const BEFORE_START = process.env.BEFORE_START ?? "States";
const TARGETS = (process.env.TARGETS ?? "Population,States,Burgs,SettlementPattern").split(",");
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
    const E = "/Fantasy-Map-Generator/extensions/economy/generators/";
    const { startSettlementReports } = await import(/* @vite-ignore */ E + "settlementReport.ts");
    const w = window as any;
    w.__reports = [];
    startSettlementReports((report: any) =>
      w.__reports.push({ money: report.conservation.money, goods: report.conservation.goods })
    );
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
          tick: (window as any).fmg.simulation?.tickCount,
          burgs: burgs.length,
          states: states.length,
          markets: getMarkets().length,
          urbanPopulation: burgs.reduce((n: number, b: any) => n + (b.population ?? 0), 0)
        }
      };
    });
  const startFlows = () =>
    page.evaluate(async () => {
      const { startMoneyFlowTotals } = await import(
        /* @vite-ignore */ "/Fantasy-Map-Generator/extensions/economy/generators/accounts.ts"
      );
      (window as any).__flows = startMoneyFlowTotals();
    });
  /** The ledger's posts by account kind, and `external`'s by channel. */
  const stopFlows = () =>
    page.evaluate(() => {
      const flows = (window as any).__flows;
      flows.stop();
      const byKind: Record<string, number> = {};
      const external: Record<string, number> = {};
      for (const channels of flows.totals.byStep.values())
        for (const [channel, kinds] of channels)
          for (const [kind, delta] of kinds) {
            byKind[kind] = (byKind[kind] ?? 0) + delta;
            if (kind === "external") external[channel] = (external[channel] ?? 0) + delta;
          }
      return { byKind, external };
    });
  const advance = (y: number, m: number, d: number) =>
    page.evaluate(([y, m, d]) => (window as any).fmg.actions.advanceTime(y, m, d), [y, m, d]);
  const press = (action: string) =>
    page.evaluate(a => {
      document.dispatchEvent(new CustomEvent("react-tool-action", { detail: { action: a } }));
    }, action);
  const takeReports = () =>
    page.evaluate(() => {
      const w = window as any;
      const out = w.__reports;
      w.__reports = [];
      return out as { money: number; goods: number }[];
    });

  const measure = async (target: string, started: boolean) => {
    const before = await read();
    const errorsBefore = errors.length;
    await takeReports();
    await startFlows();
    await press(`regenerate${target}`);
    await page.waitForTimeout(5000);
    const posted = await stopFlows();
    const after = await read();
    // Each account kind's change the ledger did not receive.
    const gaps = Object.fromEntries(
      Object.keys(after.balance.accounts)
        .map(k => [k, after.balance.accounts[k] - before.balance.accounts[k] - (posted.byKind[k] ?? 0)])
        .filter(([, d]) => Math.abs(d as number) > 0.01)
    );
    const net = after.balance.money - before.balance.money + (posted.byKind.external ?? 0);
    await advance(0, 1, 0);
    await page.waitForTimeout(1500);
    const reports = await takeReports();
    const row = {
      seed: SEED,
      target,
      started,
      worldBefore: before.world,
      worldAfter: after.world,
      moneyBefore: before.balance.money,
      moneyAfter: after.balance.money,
      external: posted.external,
      gaps,
      net,
      missingOwners: after.balance.missingOwners.length,
      nextMonthResiduals: reports,
      errors: errors.slice(errorsBefore)
    };
    appendFileSync(OUT, `${JSON.stringify(row)}\n`);
    console.log(
      target,
      started ? "after start" : "before start",
      `money ${before.balance.money.toFixed(0)} -> ${after.balance.money.toFixed(0)}`,
      `external ${JSON.stringify(posted.external)}`,
      `gaps ${JSON.stringify(gaps)}`,
      `net ${net.toFixed(2)}`,
      `burgs ${before.world.burgs} -> ${after.world.burgs}`,
      `states ${before.world.states} -> ${after.world.states}`,
      `residuals ${JSON.stringify(reports)}`,
      `errors ${row.errors.length}`
    );
  };

  if (BEFORE_START) await measure(BEFORE_START, false);
  await advance(0, 1, 0);
  await page.waitForTimeout(1500);
  for (const target of TARGETS) await measure(target, true);
  console.log("page errors", errors.length, [...new Set(errors)].slice(0, 10));
} finally {
  await browser.close();
  server.stop();
}
process.exit(0);
