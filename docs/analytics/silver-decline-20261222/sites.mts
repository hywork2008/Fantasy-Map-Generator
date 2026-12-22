// Why silver and gold fell after Decisions 12 and 14 (docs/analytics/silver-decline-20261222.md): every mine and
// smelter over months <from>..<to>, with its deposit's type and yields, its crew against the full crew, its hiring
// share (getExtractionStaffing) and what it put on the market by commodity, and why each output stopped (gates).
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> <from> <to>
import { readFileSync, writeFileSync } from "node:fs";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { getExtractionStaffing } from "../../../src/extensions/economy/generators/basicEmployment";
import { setExtractionObserver } from "../../../src/extensions/economy/generators/extractionObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, fromArg, toArg] = process.argv.slice(2);
const from = Number(fromArg);
const to = Number(toArg);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();

type Site = {
  kind: "mine" | "smelter";
  id: number;
  depositId: number;
  marketId: number;
  months: number;
  out: Record<string, number>;
  gates: Record<string, number>;
  hiringShare: number;
  crewShare: number;
  priceRatio: Record<string, number>;
};
const sites = new Map<string, Site>();
let recording = false;
const site = (kind: Site["kind"], id: number, depositId: number, marketId: number) => {
  const key = `${kind}:${id}:${depositId}`;
  let s = sites.get(key);
  if (!s) {
    s = { kind, id, depositId, marketId, months: 0, out: {}, gates: {}, hiringShare: 0, crewShare: 0, priceRatio: {} };
    sites.set(key, s);
  }
  return s;
};
setExtractionObserver({
  mine: o => {
    if (!recording) return;
    const s = site("mine", o.mineId, o.depositId, o.marketId);
    for (const y of o.yields) {
      s.out[y.commodity] = (s.out[y.commodity] ?? 0) + (y.suppliedUnits ?? 0);
      s.gates[`${y.commodity}:${y.gate}`] = (s.gates[`${y.commodity}:${y.gate}`] ?? 0) + 1;
      if (y.priceRatio !== undefined) s.priceRatio[y.commodity] = (s.priceRatio[y.commodity] ?? 0) + y.priceRatio;
    }
  },
  smelter: o => {
    if (!recording) return;
    const s = site("smelter", o.smelterId, o.depositId, o.marketId);
    if (o.stoppedBy) s.gates[`stopped:${o.stoppedBy}`] = (s.gates[`stopped:${o.stoppedBy}`] ?? 0) + 1;
    for (const ore of o.ores) {
      s.out[ore.commodity] = (s.out[ore.commodity] ?? 0) + (ore.ingotsDelivered ?? 0);
      s.gates[`${ore.commodity}:${ore.gate}`] = (s.gates[`${ore.commodity}:${ore.gate}`] ?? 0) + 1;
    }
  }
});

let done = 0;
if (from > 1) {
  await advanceWorld(host, { months: from - 1 });
  done = from - 1;
}
recording = true;
while (done < to) {
  await advanceWorld(host, { months: 1 });
  done++;
  // The crews after the month's review, read as the review reckons them.
  for (const { rows } of getExtractionStaffing().values()) {
    for (const row of rows) {
      const s = site(row.kind, row.id, row.depositId, 0);
      s.months++;
      s.hiringShare += row.hiringShare;
      s.crewShare += row.crewPoints > 0 ? row.workerPoints / row.crewPoints : 0;
    }
  }
}

const deposits = new Map(getMineralDeposits().map(d => [d.i, d]));
const mines = new Map(getMineOperations().map(m => [m.i, m]));
const smelters = new Map(getSmelterOperations().map(s => [s.i, s]));
const rows = [...sites.values()].map(s => {
  const d = deposits.get(s.depositId);
  const months = Math.max(1, s.months);
  return {
    ...s,
    marketId: s.marketId || (s.kind === "mine" ? mines.get(s.id)?.marketId : smelters.get(s.id)?.marketId),
    type: d?.type,
    yields: d?.yields.map(y => `${y.commodity}:${y.annualCapacityTons}`),
    hiringShare: Number((s.hiringShare / months).toFixed(3)),
    crewShare: Number((s.crewShare / months).toFixed(3)),
    out: Object.fromEntries(Object.entries(s.out).map(([k, v]) => [k, Number(v.toFixed(2))]))
  };
});
writeFileSync(output, JSON.stringify(rows, null, 1));
