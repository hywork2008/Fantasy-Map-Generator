/**
 * Drives the app in a real browser: stock totals, settlement reports after map preparation, regeneration, clearing the
 * history, and loading a save. Prints the reports' residuals and undeclared moves.
 * Run from the repository root: npx tsx docs/analytics/settlement-browser-check-20261203/check.mts <output directory>
 */
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { startDevServer } from "../../../scripts/lib/viteDevServer.mjs";
const OUT = process.argv[2];
const EXT = ["characters", "economy", "nobility", "shipbuilding"];
const server = await startDevServer();
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const log = (...a: unknown[]) => console.log(...a);
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  await ctx.addInitScript("globalThis.__name = globalThis.__name || (fn => fn);");
  await ctx.addInitScript(ids => {
    if (sessionStorage.getItem("zz")) return;
    sessionStorage.setItem("zz", "1");
    localStorage.clear();
    for (const [k, v] of Object.entries({ culturesSet: "european", mapScope: "province", mapScopeCells: "1500", initialSettlementPattern: "standard",
      "fmg-extensions": JSON.stringify({ state: { enabledExtensions: Object.fromEntries(ids.map((i: string) => [i, true])) }, version: 0 }) })) localStorage.setItem(k, v);
    document.addEventListener("fmg:map-ready-tasks-completed", () => { (window as any).__r = ((window as any).__r ?? 0) + 1; });
  }, EXT);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.status() >= 400) errors.push("HTTP " + r.status() + " " + r.url()); });
  page.on("requestfailed", r => errors.push("FAILED " + r.url()));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
  await page.goto(`${server.url}?seed=424242&width=1280&height=800`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.evaluate(() => { const poll = () => { const b = [...document.querySelectorAll("button")].find(b => b.textContent === "Generate entire map") as HTMLButtonElement; if (b && !b.disabled) b.click(); else if (!(window as any).fmg?.world?.mapId) setTimeout(poll, 50); }; poll(); });
  const ready = (n: number) => page.waitForFunction(c => ((window as any).__r ?? 0) >= c, n, { timeout: 300000 });
  await ready(1);
  const state = (label: string) => page.evaluate(async label => {
    const B = "/Fantasy-Map-Generator/extensions/economy/";
    const { useBalanceHistoryState } = await import(/* @vite-ignore */ B + "store/balanceHistoryState.ts");
    const { getAllStockData, getTotalStock } = await import(/* @vite-ignore */ B + "generators/economyTotals.ts");
    const { currentStocks } = await import(/* @vite-ignore */ B + "generators/goodsBalanceLedger.ts");
    const { getGoods } = await import(/* @vite-ignore */ B + "economyContext.ts");
    const s = useBalanceHistoryState.getState();
    const goods = getGoods();
    const stocks: Map<number, number> = currentStocks();
    const staple = goods.find((g: any) => g.tags.includes("stapleFood"));
    let recount = 0, crops = 0;
    for (const [id, u] of stocks) { const g = goods.find((x: any) => x.i === id); if (g === staple) continue; if (g.tags.includes("stapleCrop")) crops += u; recount += u; }
    const data = getAllStockData();
    return { label, snapshots: s.snapshots.map((x: any) => [x.label, `${x.year}-${x.month}-${x.day}`, Math.round(x.goods.totalStock)]),
      intervals: s.intervals.length, worstGap: Math.max(0, ...s.intervals.map((i: any) => Math.abs(i.accountingGap))),
      liveTotal: Math.round(getTotalStock(data)), naiveSumWithStapleTwice: Math.round(Object.values(data).reduce((n: number, d: any) => n + d.total, 0)),
      recountWithoutStapleRow: Math.round(recount), stapleRow: Math.round(data[staple?.i]?.total ?? 0), cropRows: Math.round(crops),
      reports: s.settlementReports.map((r: any) => ({ kind: r.kind, from: `${r.start.year}-${r.start.month}-${r.start.day}`, to: `${r.end.year}-${r.end.month}-${r.end.day}`, money: r.conservation.money, goods: r.conservation.goods, undeclared: r.undeclaredMoves?.length ?? 0,
        residuals: Object.entries(r.money.residual).filter(([, v]: any) => Math.abs(v) > 0.001) , worstGoods: r.goods.stocks.filter((g: any) => Math.abs(g.residual) > 0.001).slice(0, 5).map((g: any) => [g.good, g.residual]) })) };
  }, label);
  const show = async (l: string) => { const s = await state(l); log(JSON.stringify(s, null, 1)); return s; };
  const advance = (y: number, m: number, d: number) => page.evaluate(([y, m, d]) => (window as any).fmg.actions.advanceTime(y, m, d), [y, m, d]);
  const action = (a: string) => page.evaluate(a => { document.dispatchEvent(new CustomEvent("react-tool-action", { detail: { action: a } })); }, a);
  const regen = (target: string) => page.evaluate(async t => { (window as any).fmg.extensionAPI.dispatchExtensionCommand({ extensionId: "economy", name: "regenerate", payload: { target: t } }); }, target);
  const pause = (ms: number) => page.waitForTimeout(ms);

  await show("1 map ready");
  await advance(0, 1, 0); await pause(1500);
  await show("2 after one month");
  await action("balanceHistoryButton"); await pause(1000);
  const rows = () => page.evaluate(() => [...document.querySelectorAll(".fmg-dialog--table")].flatMap(d => [...d.querySelectorAll("tbody tr")].slice(0, 12).map(r => (r as HTMLElement).innerText.replace(/\s+/g, " "))));
  log("dialog rows", await rows());
  await page.screenshot({ path: `${OUT}/1-history.png` });
  for (const t of ["economy", "markets", "production"]) {
    try { await regen(t); await pause(500); log("regenerate ok", t); } catch (e) { log("regenerate failed", t, String(e).slice(0, 400)); }
    await advance(0, 1, 0); await pause(1500);
    await show(`3 regenerate ${t}, then one month`);
  }
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), page.getByRole("button", { name: "Download Settlement Reports (NDJSON)" }).click()]);
  await dl.saveAs(`${OUT}/reports.ndjson`); log("download", dl.suggestedFilename());
  await advance(0, 0, 10);
  await page.getByRole("button", { name: "Clear History" }).click(); await pause(500);
  await show("4 cleared mid-month");
  log("dialog after clear", await rows()); await page.screenshot({ path: `${OUT}/2-cleared.png` });
  await advance(0, 1, 0); await pause(1000); await advance(0, 1, 0); await pause(1000);
  await show("5 two months after clear");
  await page.screenshot({ path: `${OUT}/3-after-clear.png` });
  await action("balanceHistoryButton"); await pause(500);
  await action(process.argv[3] ?? "editGoods"); await pause(2000);
  log("goods editor text", await page.evaluate(() => [...document.querySelectorAll(".fmg-dialog--table, [role=dialog], .fmg-dialog")].map(d => (d as HTMLElement).innerText.split("\n").slice(0, 0))), await page.locator("#goodsStock").innerText());
  await page.screenshot({ path: `${OUT}/4-goods.png` });
  const b64 = await page.evaluate(async () => { const b = new Uint8Array(await (await (window as any).fmg.actions.prepareWorldArchive()).arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); });
  writeFileSync(`${OUT}/saved.fmg`, Buffer.from(b64, "base64"));
  const n = await page.evaluate(() => (window as any).__r ?? 0);
  await page.locator("#fileInputs #mapToLoad").setInputFiles(`${OUT}/saved.fmg`);
  await ready(n + 1); await pause(1500);
  await show("6 loaded the saved map"); await advance(0, 1, 0); await pause(1000); await show("7 one month after load");
  log("page errors", errors.length, [...new Set(errors)].slice(0, 20));
} finally { await browser.close(); server.stop(); }
process.exit(0);
