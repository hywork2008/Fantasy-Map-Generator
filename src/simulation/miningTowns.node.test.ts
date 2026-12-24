// @vitest-environment node
/**
 * Mining towns (docs/plan/mineral-earth-composition.md §4.5): a large mine opened away from any town founds one of
 * the mining-town group on its deposit, for its mine's and furnace's crews, peopled from the countryside around it (people moved, not made), joined to
 * the roads, and the mine belongs to it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { getMineOperations, getMineralDeposits, getWorldContext } from "@/extensions/economy/economyContext";
import { miningForBurg } from "@/extensions/economy/generators/burgSiteEconomy";
import { getMineEmploymentPeople } from "@/extensions/economy/generators/mineOperations";
import {
  foundMiningTownsForOperations,
  MINING_TOWN_MIN_CREW
} from "@/extensions/economy/generators/miningTownFounding";
import { SmelterOperations } from "@/extensions/economy/generators/smelterOperations";
import { MINING_TOWN_GROUP } from "@/generators/burgDemographics";
import { Burgs } from "@/generators/burgs-generator";
import * as RegionPeople from "@/generators/earthRegionPeople";
import { createNodeSimulationHost, loadWorld } from "./adapters/node";

const peopleOf = () => {
  const { cells, burgs } = getWorldContext().pack;
  let total = 0;
  for (let cellId = 0; cellId < cells.i.length; cellId++) total += cells.pop[cellId] ?? 0;
  for (const burg of burgs) if (burg?.i && !burg.removed) total += burg.population ?? 0;
  return total;
};

/** Whether a live town stands within `hops` of `origin`. */
const hasTownWithin = (origin: number, hops: number) => {
  const { cells } = getWorldContext().pack;
  let frontier = [origin];
  const seen = new Set(frontier);
  for (let hop = 0; hop <= hops; hop++) {
    if (frontier.some(cellId => cells.burg[cellId])) return true;
    frontier = frontier.flatMap(cellId => [...(cells.c[cellId] ?? [])]).filter(cellId => !seen.has(cellId));
    for (const cellId of frontier) seen.add(cellId);
  }
  return false;
};

it("founds a mining town for a large mine away from towns, and houses the mine there afterwards", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  try {
    const world = getWorldContext();
    const { cells, burgs } = world.pack;
    const deposits = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
    const mine = getMineOperations().find(operation => {
      const deposit = deposits.get(operation.depositId);
      return (
        operation.active &&
        deposit &&
        deposit.type !== "bogIron" &&
        deposit.type !== "ironSand" &&
        (cells.state[deposit.cell] ?? 0) > 0 &&
        !hasTownWithin(deposit.cell, 2)
      );
    });
    expect(mine).toBeDefined();
    const deposit = deposits.get(mine!.depositId)!;
    // A rich seam: its crew at full staffing passes the line.
    for (const yieldInfo of deposit.yields) yieldInfo.annualCapacityTons *= 20;
    const crew = getMineEmploymentPeople(deposit, mine);
    expect(crew).toBeGreaterThanOrEqual(MINING_TOWN_MIN_CREW);

    // The town houses the furnace's crew beside the mine's (mineral-earth-composition.md §11, Decision 13A).
    const furnaceCrew = SmelterOperations.estimateCrewPeople(deposit, mine!.burgId);
    const people = peopleOf();
    const burgCount = burgs.length;

    // Where the map's Earth region has no towns, the mine opens without one.
    const allowsTowns = vi.spyOn(RegionPeople, "allowsTowns").mockReturnValue(false);
    expect(foundMiningTownsForOperations([mine!])).toHaveLength(0);
    expect(allowsTowns).toHaveBeenCalledWith(world, deposit.cell);
    expect(burgs.length).toBe(burgCount);
    allowsTowns.mockRestore();

    const founded = foundMiningTownsForOperations([mine!]);

    expect(founded).toHaveLength(1);
    const town = burgs[founded[0].burgId];
    expect(burgs.length).toBe(burgCount + 1);
    expect(town.cell).toBe(deposit.cell);
    expect(town.group).toBe(MINING_TOWN_GROUP);
    expect(world.options.burgs.groups.some(group => group.name === MINING_TOWN_GROUP)).toBe(true);
    expect(mine!.burgId).toBe(town.i);
    // City Editor is handed the mine with its crew at full staffing (docs/plan/ce-meshless-mining-town.md §5).
    expect(miningForBurg(town.i!)?.mines).toEqual([
      { type: deposit.type, commodities: deposit.commodities, crewPeople: Math.round(crew) }
    ]);
    expect(town.population! * getWorldContext().populationRate).toBeCloseTo((crew + furnaceCrew) * 2, 3);
    expect(peopleOf()).toBeCloseTo(people, 6);
    expect(Object.keys(cells.routes[deposit.cell] ?? {}).length).toBeGreaterThan(0);

    // The automatic reassignment keeps the group.
    Burgs.changeGroup(town);
    expect(town.group).toBe(MINING_TOWN_GROUP);

    // The same mine again: the town on its deposit now houses it.
    expect(foundMiningTownsForOperations([mine!])).toHaveLength(0);
    expect(mine!.burgId).toBe(town.i);
  } finally {
    host.dispose();
  }
}, 300_000);
