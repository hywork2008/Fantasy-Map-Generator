#!/usr/bin/env node
/**
 * Times the meshless Generate city as the page runs it: the panel's own stage report (workers, transfer, drawing),
 * the open land that follows in its worker, and what blocks the main thread. Needs a running `npm run dev`.
 *
 *   npm run ce:meshless-page-perf -- [--seeds ms-0,ms-1,ms-2] [--group city] [--population 5000]
 *     [--fabric compact-medium-v2] [--view 2d|3d] [--farmland on|off] [--url ...] [--json out.json]
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const url = option("url", "http://localhost:5173/Fantasy-Map-Generator/city-editor/"),
  seeds = option("seeds", "ms-0,ms-1,ms-2").split(","),
  view = option("view", "2d"),
  farmland = option("farmland", "on"),
  fields = {
    settlementGroup: option("group", "city"),
    plotFabric: option("fabric", "compact-medium-v2"),
    population: option("population", "5000")
  };
const round = ms => Math.round(ms * 10) / 10;
/** The page is done when its main thread had no long task for this long. */
const QUIET_MS = 2500;

const browser = await chromium.launch({
  args: ["--enable-unsafe-webgpu", "--enable-gpu", ...(process.platform === "darwin" ? ["--use-angle=metal"] : [])]
});
const rows = [];
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await context.addInitScript(visible => {
    localStorage.setItem("fmg-city-editor:land-use-view", JSON.stringify({ landUseMode: "background", visible }));
    globalThis.longTasks = [];
    new PerformanceObserver(list => {
      for (const task of list.getEntries()) globalThis.longTasks.push([task.startTime, task.duration]);
    }).observe({ entryTypes: ["longtask"] });
  }, farmland === "on");
  const page = await context.newPage();
  page.on("pageerror", error => console.log("PAGE ERROR", error.message));
  // A source file changed meanwhile makes the dev server load the page again, and the generation is lost.
  let loads = 0;
  page.on("framenavigated", () => {
    if (++loads > 1) console.log("The page was loaded again: run this once no source file changes.");
  });
  await page.goto(url);
  // After a source change the dev server serves the page slowly: the editor must be up before it is used.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  const meshless = page.getByRole("button", { name: "Meshless", exact: true }).first();
  if (!(await page.locator("[data-generation-action=city]").count())) await meshless.click();
  await page.locator("[data-generation-action=city]").waitFor({ state: "attached" });
  const set = (field, value) =>
    page.evaluate(
      ([name, text]) => {
        const input = document.querySelector(`[data-generation-field=${name}]`);
        input.value = text;
        if (input.value !== text) throw new Error(`${name} does not take ${text}`);
        for (const type of ["input", "change"]) input.dispatchEvent(new Event(type, { bubbles: true }));
      },
      [field, value]
    );
  const generate = async seed => {
    await set("seed", seed);
    const clicked = await page.evaluate(() => {
      document.querySelector("[data-vector-generation-timings]").hidden = true;
      globalThis.longTasks.length = 0;
      const now = performance.now();
      document.querySelector("[data-generation-action=city]").click();
      return now;
    });
    await page.waitForFunction(() => !document.querySelector("[data-vector-generation-timings]").hidden, undefined, {
      timeout: 60000,
      polling: 50
    });
    await page.waitForFunction(
      ([from, quiet]) => {
        const last = Math.max(from, ...globalThis.longTasks.map(([at, ms]) => at + ms));
        return performance.now() - last > quiet;
      },
      [clicked, QUIET_MS],
      { timeout: 60000, polling: 100 }
    );
    return page.evaluate(from => {
      const box = document.querySelector("[data-vector-generation-timings]"),
        tasks = globalThis.longTasks.map(([at, ms]) => ({ atMs: at - from, ms }));
      return { totalMs: Number(box.dataset.totalMs), text: box.querySelector("pre").textContent, tasks };
    }, clicked);
  };
  for (const [field, value] of Object.entries(fields)) await set(field, value);
  // The first city loads the workers' code and the models; it is not counted.
  await generate("ms-warmup");
  if (view === "3d") {
    await page.locator(".ce-view-toggle").last().click();
    await page.waitForTimeout(5000);
  }
  for (const seed of seeds) {
    const { totalMs, text, tasks } = await generate(seed);
    // A stage run again (a town laid a second time) has a row for each run.
    const stages = {};
    for (const line of text.split("\n")) {
      const [, stage, ms] = /^(\S+)\s+([\d.]+) ms/.exec(line) ?? [];
      if (stage && stage !== "total") stages[stage] = round((stages[stage] ?? 0) + Number(ms));
    }
    const blocked = tasks.filter(task => task.ms >= 50).map(task => ({ atMs: round(task.atMs), ms: round(task.ms) }));
    rows.push({ seed, totalMs, settledMs: round(Math.max(0, ...tasks.map(t => t.atMs + t.ms))), stages, blocked });
    console.log(
      `${seed}\t${totalMs} ms to the drawn town\tlast long task ends ${rows.at(-1).settledMs} ms\tblocked ${blocked.map(b => `${Math.round(b.atMs)}+${Math.round(b.ms)}`).join(" ")}`
    );
  }
  const stages = [...new Set(rows.flatMap(row => Object.keys(row.stages)))]
    .map(stage => [stage, rows.reduce((sum, row) => sum + (row.stages[stage] ?? 0), 0) / rows.length])
    .sort((a, b) => b[1] - a[1]);
  console.log("\nmean ms per town");
  for (const [stage, ms] of stages.slice(0, 15)) console.log(`${ms.toFixed(1).padStart(9)}  ${stage}`);
} finally {
  await browser.close();
}
const json = option("json", "");
if (json) {
  const git = (...command) => execFileSync("git", command, { encoding: "utf8" }).trim();
  const report = {
    format: "ce-meshless-page-benchmark",
    version: 1,
    measuredAtUtc: new Date().toISOString(),
    revision: git("rev-parse", "HEAD"),
    changedSources: git("status", "--porcelain", "--", "src").split("\n").filter(Boolean),
    environment: { node: process.version, cpu: cpus()[0]?.model, browser: "Playwright Chromium, dev server" },
    settings: { ...fields, view, farmland },
    rows
  };
  writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`);
}
