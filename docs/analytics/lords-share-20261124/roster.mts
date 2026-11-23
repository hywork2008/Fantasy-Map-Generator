/**
 * Lords' share (lords-share-20261124.md §6): loads a saved world, builds the organizations and
 * families roster (the Characters dialog's tab) and counts the role seats by role name and class,
 * the holdings by dignity with their knight fees, and the population, by state and in all.
 *
 *   npx tsx docs/analytics/lords-share-20261124/roster.mts <world.fmg> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { buildWorldRoster } from "../../../src/extensions/characters/roster/build";
import { getHoldingsLedger } from "../../../src/extensions/nobility/nobilityContext";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { regimeForState } from "../../../src/extensions/nobility/holdings/assignGaelicHoldings";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();

const world = getWorldContext();
const rate = world.populationRate ?? 1000;
const urbanization = world.urbanization ?? 1;
const roster = buildWorldRoster();
const states = (world.pack.states as any[]).filter(s => s?.i && !s.removed);
const byState: Record<number, any> = {};
for (const s of states) {
  const cells = Array.from(world.pack.cells.i as ArrayLike<number>).filter(c => world.pack.cells.state[c] === s.i);
  const rural = cells.reduce((n, c) => n + (world.pack.cells.pop[c] || 0), 0) * rate;
  const town = (world.pack.burgs as any[])
    .filter(b => b?.i && !b.removed && b.state === s.i)
    .reduce((n, b) => n + (b.population ?? 0) * rate * urbanization, 0);
  byState[s.i] = { name: s.name, form: s.form, regime: regimeForState(s) ?? null, people: rural + town, roles: {}, classes: {}, dignities: {}, knightFees: 0 };
}
const orgState = new Map(roster.organizations.map(o => [o.id, o.stateId]));
for (const role of roster.roles) {
  const st = byState[orgState.get(role.organizationId) ?? -1];
  if (!st || !(role.count > 0)) continue;
  st.roles[role.name] = (st.roles[role.name] ?? 0) + role.count;
  st.classes[role.roleClass ?? "none"] = (st.classes[role.roleClass ?? "none"] ?? 0) + role.count;
}
for (const h of getHoldingsLedger()) {
  const st = byState[h.stateId];
  if (!st || h.retiredYear !== undefined) continue;
  const key = `${h.holderKind}:${h.dignity ?? h.office}`;
  st.dignities[key] = (st.dignities[key] ?? 0) + 1;
  st.knightFees += h.knightFees ?? 0;
}
writeFileSync(output, JSON.stringify({ input, states: byState }, null, 1));
