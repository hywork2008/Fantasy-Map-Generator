/**
 * Phase 6 calibration harness for Nobility Domain Governance, Rebellion, and Feuds
 * (docs/plan/nobility-roster-ui-and-domain-governance.md §8 Phase 6).
 *
 * Runs 4 conditions (peacetime, famine, heavy_tax, border_conflict) for 36 months on a small map
 * and records money conservation, rural population movement, rebellion stage rates, infrastructure
 * floors, and domestic feud / liege counterplay metrics.
 *
 * Usage: npx tsx scripts/auditNobilityGovernanceCalibration.mts <archive.fmg> <raw-out-dir> [months=36]
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addMoneyLedger } from "../src/extensions/economy/generators/accounts";
import {
  executeLordForeignWarAction,
  findAdjacentWarTargets,
  startDomainFeud
} from "../src/extensions/nobility/holdings/domainFeuds";
import { ensureHoldingsLedger } from "../src/extensions/nobility/holdings/ledgerRefresh";
import {
  ensureHoldingGovernance,
  getConflictAuthorizations,
  getDomainFeuds,
  getHoldingGovernance,
  getHoldingsLedger,
  getOutlawedUntilYear,
  setHoldingGovernance
} from "../src/extensions/nobility/nobilityContext";
import { advanceWorld, createNodeSimulationHost } from "../src/simulation/adapters/node";

type Condition = "peacetime" | "famine" | "heavy_tax" | "border_conflict";

const [inputPath, rawOutDir, monthsArg = "36"] = process.argv.slice(2);
const months = Number(monthsArg);
if (!inputPath || !rawOutDir || !Number.isSafeInteger(months) || months < 1) {
  throw new Error("Usage: auditNobilityGovernanceCalibration.mts <archive.fmg> <raw-out-dir> [months=36]");
}

const archiveBytes = readFileSync(inputPath);
const archiveSha256 = createHash("sha256").update(archiveBytes).digest("hex");
mkdirSync(rawOutDir, { recursive: true });

function sumRuralPop(cells: { h: ArrayLike<number>; pop: ArrayLike<number>; i: ArrayLike<number> }): number {
  let sum = 0;
  for (let idx = 0; idx < cells.i.length; idx++) {
    const c = cells.i[idx]!;
    if ((cells.h[c] ?? 0) >= 20) sum += Math.max(0, cells.pop[c] ?? 0);
  }
  return Math.round(sum * 100) / 100;
}

async function runCondition(condition: Condition) {
  const host = createNodeSimulationHost();
  let govChannelNet = 0;
  let govChannelOps = 0;
  const channelNets: Record<string, number> = {};

  const removeLedger = addMoneyLedger({
    post(_kind, channel, delta) {
      if (channel.startsWith("governance.") || channel.startsWith("war.") || channel.startsWith("feud.")) {
        govChannelNet += delta;
        govChannelOps += 1;
        channelNets[channel] = Math.round(((channelNets[channel] ?? 0) + delta) * 10000) / 10000;
      }
    }
  });

  const started = performance.now();
  try {
    await host.loadArchive(new Uint8Array(archiveBytes));
    await host.prepare();

    const world = host.world;
    const pack = world.pack;
    ensureHoldingsLedger();

    const initialHoldings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
    const ruralPopStart = sumRuralPop(pack.cells);

    // Condition-specific setup
    let seededFeuds = 0;
    let seededForeignActions = 0;
    let seededCounterplays: Record<string, number> = {};

    if (condition === "heavy_tax") {
      for (let idx = 0; idx < initialHoldings.length; idx++) {
        if (idx % 2 !== 0) continue;
        const h = initialHoldings[idx]!;
        const gov = ensureHoldingGovernance(h.id);
        setHoldingGovernance(h.id, {
          ...gov,
          burdenCorvee: 4,
          customaryRentDelta: 0.1,
          forestAccessPolicy: "enclosed",
          justicePolicy: "extortive"
        });
      }
    } else if (condition === "border_conflict") {
      world.options.conflictAutonomy = "autonomous";
      for (const h of initialHoldings) {
        if (seededForeignActions < 6) {
          const targets = findAdjacentWarTargets(h.id);
          const foreign = targets.foreign[0];
          if (foreign) {
            const mode = seededForeignActions % 2 === 0 ? "border_raid" : "formal";
            const res = executeLordForeignWarAction(h.id, foreign.stateId, mode, {
              targetHoldingId: foreign.counterpartHoldingIds[0]
            });
            if (res.ok) {
              seededForeignActions += 1;
              seededCounterplays[res.counterplay] = (seededCounterplays[res.counterplay] ?? 0) + 1;
            }
          }
        }
        if (seededFeuds < 10) {
          const targets = findAdjacentWarTargets(h.id);
          const dom = targets.domestic[0];
          if (dom) {
            const mode = seededFeuds % 2 === 0 ? "formal_feud" : "undeclared_raid";
            const res = startDomainFeud(h.id, dom.holdingId, mode, "border_dispute");
            if (res.ok) {
              seededFeuds += 1;
              seededCounterplays[res.counterplay] = (seededCounterplays[res.counterplay] ?? 0) + 1;
            }
          }
        }
      }
    }

    const monthlySeries: unknown[] = [];

    for (let month = 1; month <= months; month++) {
      if (condition === "famine") {
        const stage = month <= 24 ? "severe" : "recovering";
        for (const state of pack.states ?? []) {
          if (state?.i && !state.removed) {
            (state as unknown as { droughtStage?: string }).droughtStage = stage;
          }
        }
      }

      await advanceWorld(host, { months: 1 });

      const activeHoldings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
      const stageCounts: Record<string, number> = {
        compliant: 0,
        grumbling: 0,
        evasion: 0,
        taxRefusal: 0,
        uprising: 0
      };
      let opinionSum = 0;
      let trustSum = 0;
      let unrestSum = 0;
      let cellFloorCount = 0;
      let burgFloorCount = 0;
      let activeProjects = 0;
      let outlawedCount = 0;

      for (const h of activeHoldings) {
        const gov = getHoldingGovernance(h.id);
        if (!gov) continue;
        stageCounts[gov.rebellionStage] = (stageCounts[gov.rebellionStage] ?? 0) + 1;
        opinionSum += gov.opinion;
        trustSum += gov.customaryTrust;
        unrestSum += gov.unrest;
        cellFloorCount += Object.keys(gov.cellInfrastructureFloors ?? {}).length;
        burgFloorCount += Object.keys(gov.burgSanitationFloors ?? {}).length;
        activeProjects += gov.activeProjects.length;
        if (getOutlawedUntilYear(h.id) !== undefined) outlawedCount += 1;
      }

      const feuds = getDomainFeuds();
      const n = Math.max(1, activeHoldings.length);
      monthlySeries.push({
        month,
        activeHoldings: activeHoldings.length,
        ruralPop: sumRuralPop(pack.cells),
        stageCounts,
        avgOpinion: Math.round((opinionSum / n) * 100) / 100,
        avgTrust: Math.round((trustSum / n) * 100) / 100,
        avgUnrest: Math.round((unrestSum / n) * 100) / 100,
        cellFloorCount,
        burgFloorCount,
        activeProjects,
        outlawedCount,
        totalFeuds: feuds.length,
        resolvedFeuds: feuds.filter(f => f.resolvedYear !== undefined).length,
        govChannelNet: Math.round(govChannelNet * 10000) / 10000
      });
    }

    const feuds = getDomainFeuds();
    const crownInterventionCounts: Record<string, number> = {};
    for (const feud of feuds) {
      crownInterventionCounts[feud.crownInterventionStage] =
        (crownInterventionCounts[feud.crownInterventionStage] ?? 0) + 1;
    }

    let lordConflictAuthCount = 0;
    for (const state of pack.states ?? []) {
      if (!state?.i || state.removed) continue;
      for (const auth of Object.values(getConflictAuthorizations(state))) {
        if (auth.origin === "lord_declared" || auth.origin === "lord_unauthorized") {
          lordConflictAuthCount += 1;
        }
      }
    }

    const ruralPopEnd = sumRuralPop(pack.cells);
    const last = monthlySeries[monthlySeries.length - 1] as Record<string, unknown>;
    const elapsedMs = Math.round(performance.now() - started);

    const fullOutput = {
      condition,
      months,
      archivePath: inputPath,
      archiveSha256,
      elapsedMs,
      initialActiveHoldings: initialHoldings.length,
      ruralPopStart,
      ruralPopEnd,
      ruralPopDeltaPct: Math.round(((ruralPopEnd - ruralPopStart) / Math.max(1, ruralPopStart)) * 10000) / 100,
      govChannelOps,
      govChannelNet: Math.round(govChannelNet * 10000) / 10000,
      channelNets,
      seededFeuds,
      seededForeignActions,
      seededCounterplays,
      crownInterventionCounts,
      lordConflictAuthCount,
      finalSnapshot: last,
      monthlySeries
    };

    const rawFile = join(rawOutDir, `calibration-${condition}.json`);
    const jsonText = JSON.stringify(fullOutput, null, 2);
    writeFileSync(rawFile, jsonText);
    const rawSha256 = createHash("sha256").update(jsonText).digest("hex");

    console.error(
      `[phase6] ${condition} done in ${Math.round(elapsedMs / 1000)}s: holdings=${initialHoldings.length} govNet=${fullOutput.govChannelNet} stages=${JSON.stringify(last.stageCounts)} feuds=${feuds.length}`
    );

    return {
      condition,
      rawFile,
      rawSha256,
      bytes: Buffer.byteLength(jsonText),
      elapsedMs,
      initialActiveHoldings: initialHoldings.length,
      ruralPopStart,
      ruralPopEnd,
      ruralPopDeltaPct: fullOutput.ruralPopDeltaPct,
      govChannelOps,
      govChannelNet: fullOutput.govChannelNet,
      seededFeuds,
      seededForeignActions,
      seededCounterplays,
      crownInterventionCounts,
      lordConflictAuthCount,
      finalSnapshot: last
    };
  } finally {
    removeLedger();
    host.dispose();
  }
}

const conditions: Condition[] = ["peacetime", "famine", "heavy_tax", "border_conflict"];
const summaries = [];
for (const condition of conditions) {
  summaries.push(await runCondition(condition));
}

const summaryPath = join(rawOutDir, "summary.json");
const summaryJson = JSON.stringify({ archivePath: inputPath, archiveSha256, months, summaries }, null, 2);
writeFileSync(summaryPath, summaryJson);
console.log(summaryJson);
