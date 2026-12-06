#!/usr/bin/env node
/**
 * Measures how the page's memory grows when the world is replaced repeatedly
 * (docs/plan/upstream-architecture-adoption.md, U4 and section 7).
 *
 * One browser context generates the seed once (run 0), then either regenerates the same seed N times
 * (--mode regenerate) or saves run 0's world and loads that .fmg N times (--mode load).
 * After each run it waits for deferred work, forces a full GC through the DevTools protocol
 * and records the JS heap, ArrayBuffer backing stores, DOM nodes and event listeners.
 */
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, createWriteStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
// Heap snapshots of a 10K-cell map are 1.4-2 GB each; write them under docs/analytics/raw/ and delete after use.
const usage = `Usage: node scripts/measureWorldHeap.mjs <report.json> [--mode regenerate|load] [--seed 100000001] [--repeat 10]
         [--extensions none|default|economy,...] [--server dev|preview | --url http://host/Fantasy-Map-Generator/]
         [--store key=value ...] [--settle-ms 3000] [--snapshots <dir>] [--width 1920] [--height 1080] [--timeout-ms 300000]`;
const EXTENSION_IDS = ["economy", "characters", "nobility", "shipbuilding"];
const log = message => console.error(`[world-heap] ${message}`);
const MB = bytes => bytes / 1024 / 1024;

function git(...gitArgs) {
  try {
    return execFileSync("git", gitArgs, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}
function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}
async function startServer(mode) {
  const vite = join(root, "node_modules/.bin/vite");
  const port = await freePort();
  let serveArgs = ["--port", String(port), "--strictPort", "--host", "127.0.0.1"];
  if (mode === "preview") {
    const outDir = join(tmpdir(), `fmg-heap-build-${process.pid}`);
    log(`Building production bundle into ${outDir}`);
    execFileSync(vite, ["build", "--outDir", outDir, "--emptyOutDir", "--logLevel", "warn"], {
      cwd: root,
      stdio: ["ignore", "ignore", "inherit"]
    });
    serveArgs = ["preview", "--outDir", outDir, ...serveArgs];
  }
  const child = spawn(vite, serveArgs, { cwd: root, stdio: ["ignore", "ignore", "pipe"] });
  const url = `http://127.0.0.1:${port}/Fantasy-Map-Generator/`;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited with code ${child.exitCode}`);
    try {
      if ((await fetch(url)).ok) return { url, stop: () => child.kill("SIGTERM") };
    } catch {
      /* not listening yet */
    }
    await new Promise(r => setTimeout(r, 250));
  }
  child.kill("SIGKILL");
  throw new Error(`Server did not answer ${url}`);
}

function waitForProfile(page, afterId, timeoutMs) {
  return page.evaluate(
    ({ afterId, timeoutMs }) =>
      new Promise(resolveProfile => {
        const deadline = performance.now() + timeoutMs;
        const poll = () => {
          const profile = window.fmg?.actions.getGenerationProfile();
          if (profile && profile.id > afterId) {
            const { marks } = profile;
            if ("failed" in marks) return resolveProfile({ status: "failed", id: profile.id });
            if ("map-ready" in marks && "coordinator-rendered" in marks)
              return resolveProfile({ status: "generated", id: profile.id });
          }
          const waiting = profile && profile.id > afterId && "review-waiting" in profile.marks;
          const button = [...document.querySelectorAll("button")].find(b => b.textContent === "Generate entire map");
          if (waiting && button && !button.disabled) button.click();
          if (performance.now() > deadline) return resolveProfile({ status: "timeout", id: profile?.id });
          setTimeout(poll, 10);
        };
        poll();
      }),
    { afterId, timeoutMs }
  );
}

/** Streams a heap snapshot to disk (large snapshots exceed the maximum string length). */
async function takeSnapshot(cdp, path) {
  const out = createWriteStream(path);
  const onChunk = ({ chunk }) => out.write(chunk);
  cdp.on("HeapProfiler.addHeapSnapshotChunk", onChunk);
  await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false, captureNumericValue: false });
  cdp.off("HeapProfiler.addHeapSnapshotChunk", onChunk);
  await new Promise((done, fail) => out.end(error => (error ? fail(error) : done())));
  return summarizeSnapshot(path);
}

/**
 * Reads only the header, the nodes array and the strings array of a .heapsnapshot file in one pass,
 * and returns the self size and count per constructor name (type name for non-object nodes).
 */
async function summarizeSnapshot(path) {
  let state = "header";
  let header = "";
  let nodes = new Float64Array(1 << 20);
  let nodeCount = 0;
  let number = "";
  let tail = "";
  const strings = [];
  let token = null;
  let escaped = false;
  for await (const chunk of createReadStream(path, { encoding: "utf8", highWaterMark: 1 << 22 })) {
    let i = 0;
    if (state === "header") {
      header += chunk;
      const at = header.indexOf('"nodes":[');
      if (at < 0) continue;
      const rest = header.slice(at + 9);
      header = header.slice(0, at);
      state = "nodes";
      i = chunk.length - rest.length;
    }
    for (; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (state === "nodes") {
        if (c >= 48 && c <= 57) number += chunk[i];
        else {
          if (number) {
            if (nodeCount === nodes.length) {
              const grown = new Float64Array(nodes.length * 2);
              grown.set(nodes);
              nodes = grown;
            }
            nodes[nodeCount++] = Number(number);
            number = "";
          }
          if (c === 93) state = "seek-strings";
        }
      } else if (state === "seek-strings") {
        const at = (tail + chunk.slice(i)).indexOf('"strings":[');
        if (at < 0) {
          tail = chunk.slice(-16);
          break;
        }
        i = i + at - tail.length + 10;
        tail = "";
        state = "strings";
      } else if (state === "strings") {
        if (token === null) {
          if (c === 34) token = '"';
          else if (c === 93) state = "done";
        } else {
          const start = i;
          for (; i < chunk.length; i++) {
            const d = chunk.charCodeAt(i);
            if (escaped) escaped = false;
            else if (d === 92) escaped = true;
            else if (d === 34) break;
          }
          token += chunk.slice(start, i);
          if (i < chunk.length) {
            strings.push(JSON.parse(`${token}"`));
            token = null;
          }
        }
      } else break;
    }
  }
  const { meta } = JSON.parse(`${header.replace(/,\s*$/, "")}}`).snapshot;
  const fields = meta.node_fields;
  const width = fields.length;
  const typeNames = meta.node_types[0];
  const iType = fields.indexOf("type");
  const iName = fields.indexOf("name");
  const iSize = fields.indexOf("self_size");
  const byName = new Map();
  for (let n = 0; n < nodeCount; n += width) {
    const type = typeNames[nodes[n + iType]];
    if (type === "hidden" || type === "synthetic") continue;
    const name = type === "object" || type === "native" ? strings[nodes[n + iName]] : `(${type})`;
    const entry = byName.get(name) ?? { count: 0, size: 0 };
    entry.count++;
    entry.size += nodes[n + iSize];
    byName.set(name, entry);
  }
  return byName;
}
function diffSnapshots(before, after, limit = 40) {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names]
    .map(name => {
      const b = before.get(name) ?? { count: 0, size: 0 };
      const a = after.get(name) ?? { count: 0, size: 0 };
      return { name, countDelta: a.count - b.count, sizeDeltaMB: MB(a.size - b.size), countAfter: a.count };
    })
    .sort((x, y) => y.sizeDeltaMB - x.sizeDeltaMB)
    .slice(0, limit);
}

async function sample(page, cdp, run, status, settleMs) {
  await page.waitForTimeout(settleMs);
  // Idle callbacks and deferred renders finish before the GC, so they are not counted as leaks.
  await page.evaluate(() => new Promise(r => requestIdleCallback(() => r(), { timeout: 5000 })));
  for (let i = 0; i < 3; i++) await cdp.send("HeapProfiler.collectGarbage");
  const heap = await cdp.send("Runtime.getHeapUsage");
  const dom = await cdp.send("Memory.getDOMCounters");
  const { metrics } = await cdp.send("Performance.getMetrics");
  const metric = name => metrics.find(m => m.name === name)?.value ?? null;
  const page_ = await page.evaluate(() => ({
    elements: document.querySelectorAll("*").length,
    svgElements: document.querySelectorAll("svg *").length,
    canvases: document.querySelectorAll("canvas").length,
    packCells: window.fmg?.world?.pack?.cells?.i?.length ?? null,
    burgs: window.fmg?.world?.pack?.burgs?.length ?? null,
    settlementPattern: window.fmg?.world?.options?.initialSettlementPattern ?? null
  }));
  return {
    run,
    status,
    usedHeapMB: MB(heap.usedSize),
    totalHeapMB: MB(heap.totalSize),
    embedderHeapMB: heap.embedderHeapUsedSize != null ? MB(heap.embedderHeapUsedSize) : null,
    backingStorageMB: heap.backingStorageSize != null ? MB(heap.backingStorageSize) : null,
    domNodes: dom.nodes,
    documents: dom.documents,
    jsEventListeners: dom.jsEventListeners,
    layoutObjects: metric("LayoutObjects"),
    ...page_
  };
}

function fit(rows, key) {
  // Least-squares slope per run over runs 1..N; run 0 (first load) carries one-time module state.
  const pts = rows.filter(r => r.run >= 1 && Number.isFinite(r[key]));
  if (pts.length < 2) return null;
  const n = pts.length;
  const mx = pts.reduce((s, r) => s + r.run, 0) / n;
  const my = pts.reduce((s, r) => s + r[key], 0) / n;
  const num = pts.reduce((s, r) => s + (r.run - mx) * (r[key] - my), 0);
  const den = pts.reduce((s, r) => s + (r.run - mx) ** 2, 0);
  return num / den;
}

async function main() {
  const args = process.argv.slice(2);
  const outputArg = args.shift();
  if (!outputArg || outputArg.startsWith("--")) throw new Error(usage);
  let seed = "100000001";
  let mode = "regenerate";
  let repeat = 10;
  let extensions = [];
  let serverMode = "preview";
  let externalUrl;
  let settleMs = 3000;
  let snapshotDir;
  let width = 1920;
  let height = 1080;
  let timeoutMs = 300000;
  const stored = {};
  const value = flag => {
    const val = args.shift();
    if (!val || val.startsWith("--")) throw new Error(`Missing value for ${flag}`);
    return val;
  };
  while (args.length) {
    const flag = args.shift();
    if (flag === "--seed") seed = value(flag);
    else if (flag === "--mode") mode = value(flag);
    else if (flag === "--repeat") repeat = Number(value(flag));
    else if (flag === "--extensions") {
      const val = value(flag);
      extensions = val === "none" ? [] : val === "default" ? [...EXTENSION_IDS] : val.split(",");
    } else if (flag === "--server") serverMode = value(flag);
    else if (flag === "--url") externalUrl = value(flag);
    else if (flag === "--store") {
      const [key, ...rest] = value(flag).split("=");
      stored[key] = rest.join("=");
    } else if (flag === "--settle-ms") settleMs = Number(value(flag));
    else if (flag === "--snapshots") snapshotDir = resolve(value(flag));
    else if (flag === "--width") width = Number(value(flag));
    else if (flag === "--height") height = Number(value(flag));
    else if (flag === "--timeout-ms") timeoutMs = Number(value(flag));
    else throw new Error(`Unknown option: ${flag}`);
  }
  if (!["regenerate", "load"].includes(mode)) throw new Error("--mode must be regenerate or load");
  const output = resolve(outputArg);
  if (existsSync(output)) throw new Error(`Output exists: ${output}`);
  if (snapshotDir) mkdirSync(snapshotDir, { recursive: true });

  const server = externalUrl ? { url: externalUrl, stop: () => {} } : await startServer(serverMode);
  const browser = await chromium.launch({ headless: true, args: ["--js-flags=--expose-gc"] });
  try {
    const context = await browser.newContext({ viewport: { width, height } });
    const enabled = Object.fromEntries(EXTENSION_IDS.map(id => [id, extensions.includes(id)]));
    await context.addInitScript(
      entries => {
        for (const [key, val] of Object.entries(entries)) localStorage.setItem(key, val);
        // Map-ready tasks finish after generation and after loading a file alike.
        document.addEventListener("fmg:map-ready-tasks-completed", () => {
          window.__heapReady = (window.__heapReady ?? 0) + 1;
        });
        document.addEventListener("fmg:world-loaded", () => {
          window.__heapLoaded = (window.__heapLoaded ?? 0) + 1;
        });
      },
      {
        debug: JSON.stringify({ generationProfile: true }),
        "fmg-extensions": JSON.stringify({ state: { enabledExtensions: enabled }, version: 0 }),
        // Stored keys act as locked options, e.g. culturesSet=european for the Standard settlement pattern.
        ...stored
      }
    );
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    await cdp.send("HeapProfiler.enable");

    const url = new URL(server.url);
    url.searchParams.set("seed", seed);
    url.searchParams.set("width", String(width));
    url.searchParams.set("height", String(height));
    await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForFunction(() => window.fmg?.actions?.getGenerationProfile, null, { timeout: timeoutMs });
    let { status, id } = await waitForProfile(page, 0, timeoutMs);
    const rows = [await sample(page, cdp, 0, status, settleMs)];
    log(`run 0 ${status} heap=${rows[0].usedHeapMB.toFixed(1)}MB nodes=${rows[0].domNodes}`);
    const snapshots = {};
    if (snapshotDir) snapshots.first = await takeSnapshot(cdp, join(snapshotDir, "run0.heapsnapshot"));
    let archivePath;
    if (mode === "load") {
      // Run 0's world, saved once and loaded again on every run.
      const base64 = await page.evaluate(async () => {
        const blob = await window.fmg.actions.prepareWorldArchive();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(binary);
      });
      archivePath = join(tmpdir(), `fmg-heap-${process.pid}.fmg`);
      writeFileSync(archivePath, Buffer.from(base64, "base64"));
    }

    for (let run = 1; run <= repeat; run++) {
      const started = performance.now();
      if (mode === "load") {
        const before = await page.evaluate(() => ({ ready: window.__heapReady ?? 0, loaded: window.__heapLoaded ?? 0 }));
        await page.locator("#fileInputs #mapToLoad").setInputFiles(archivePath);
        try {
          // Map-ready tasks run after a load only when an extension registered one.
          await page.waitForFunction(
            ({ before, waitTasks }) =>
              (window.__heapLoaded ?? 0) > before.loaded && (!waitTasks || (window.__heapReady ?? 0) > before.ready),
            { before, waitTasks: extensions.length > 0 },
            { timeout: timeoutMs }
          );
        } catch (error) {
          await page.screenshot({ path: `${output}.timeout.png` });
          throw error;
        }
        status = "loaded";
      } else {
        await page.evaluate(s => window.fmg.actions.regenerateMap({ seed: s }), seed);
        ({ status, id } = await waitForProfile(page, id, timeoutMs));
      }
      const row = await sample(page, cdp, run, status, settleMs);
      row.wallMs = performance.now() - started;
      rows.push(row);
      log(
        `run ${run} ${status} heap=${row.usedHeapMB.toFixed(1)}MB backing=${row.backingStorageMB?.toFixed(1)}MB ` +
          `nodes=${row.domNodes} listeners=${row.jsEventListeners} elements=${row.elements}`
      );
      if (snapshotDir && run === 1) snapshots.second = await takeSnapshot(cdp, join(snapshotDir, `run1.heapsnapshot`));
    }
    if (snapshotDir) snapshots.last = await takeSnapshot(cdp, join(snapshotDir, `run${repeat}.heapsnapshot`));

    const first = rows.find(r => r.run === 1);
    const last = rows.at(-1);
    const keys = ["usedHeapMB", "backingStorageMB", "embedderHeapMB", "domNodes", "jsEventListeners", "elements", "layoutObjects"];
    const report = {
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      gitHead: git("rev-parse", "HEAD"),
      gitDirty: Boolean(git("status", "--porcelain", "--untracked-files=no")),
      browser: `chromium ${browser.version()}`,
      server: externalUrl ? `url:${externalUrl}` : serverMode,
      mode,
      seed,
      repeat,
      extensions,
      localStorage: stored,
      viewport: { width, height },
      settleMs,
      pageErrors,
      rows,
      summary: Object.fromEntries(
        keys.map(key => [
          key,
          {
            run0: rows[0][key],
            run1: first?.[key] ?? null,
            last: last[key],
            growthRun1ToLast: first && Number.isFinite(first[key]) ? last[key] - first[key] : null,
            slopePerRun: fit(rows, key)
          }
        ])
      ),
      ...(snapshotDir
        ? {
            snapshotDiff: {
              run0VsRun1: diffSnapshots(snapshots.first, snapshots.second),
              run1VsLast: diffSnapshots(snapshots.second, snapshots.last)
            }
          }
        : {})
    };
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
    const s = report.summary;
    log(
      `heap run1=${s.usedHeapMB.run1?.toFixed(1)}MB last=${s.usedHeapMB.last.toFixed(1)}MB slope=${s.usedHeapMB.slopePerRun?.toFixed(2)}MB/run; ` +
        `nodes slope=${s.domNodes.slopePerRun?.toFixed(0)}/run; listeners slope=${s.jsEventListeners.slopePerRun?.toFixed(0)}/run`
    );
    log(`Wrote ${output}`);
  } finally {
    await browser.close().catch(() => {});
    server.stop();
  }
}

try {
  await main();
} catch (error) {
  log(error?.stack ?? String(error));
  process.exitCode = 1;
}
