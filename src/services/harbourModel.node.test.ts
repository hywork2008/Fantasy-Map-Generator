// @vitest-environment node
/**
 * Harbour read model, stage H1 (docs/plan/fmg-harbour-model.md §4), on the committed golden fixture.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { createNodeSimulationHost } from "../simulation/adapters/node";
import { optionsStore } from "../state/optionsStore";
import { burgHarbours, deriveHarbours, getHarbours } from "./harbourModel";

it("derives one harbour per water a port town faces", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost({ extensions: [] });
  await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const world = host.world;
  const unit = optionsStore.getState().distanceUnit;
  const harbours = deriveHarbours(world, unit);

  // 8 sea and 15 river flags; the 4 towns with both are one estuary harbour each.
  const kinds: Record<string, number> = {};
  for (const h of harbours) kinds[h.kind] = (kinds[h.kind] ?? 0) + 1;
  expect(kinds).toEqual({ estuary: 4, sea: 4, river: 11 });
  expect(harbours.map(h => h.i)).toEqual(harbours.map((_, i) => i));
  for (const harbour of harbours) {
    const burg = world.pack.burgs[harbour.burg];
    expect(burg.port).toBeTruthy();
    expect(harbour.cell).toBe(burg.cell);
    expect(harbour.source).toBe("port-flags");
    if (harbour.kind === "estuary") {
      expect(harbour.vessels).toEqual(["sea", "river"]);
      expect(harbour.frontages.map(f => f.kind)).toEqual(["sea", "river"]);
      expect(harbour.riverId).toBe(burg.waterAccess?.riverId);
    }
    if (harbour.status === "valid") {
      expect(harbour.quay).not.toBeNull();
      expect(harbour.frontages.every(f => f.status === "valid")).toBe(true);
    } else expect(harbour.reason).toBe(harbour.frontages.find(f => f.status === "invalid")?.reason);
    if (harbour.normal) expect(Math.hypot(...harbour.normal)).toBeCloseTo(1, 6);
  }
  // Default scope accepts a quay on the adjacent water cell; town-cell-only rejects the two such sea quays.
  expect(harbours.filter(h => h.status === "invalid")).toHaveLength(0);
  const strict = deriveHarbours(world, unit, { quayScope: "homeCell" }).filter(h => h.status === "invalid");
  expect(strict.map(h => h.reason)).toEqual(["quay-outside-scope", "quay-outside-scope"]);

  // Read-only: deriving writes nothing, and the live world's list is cached until a commit.
  expect(world.pack.harbours).toBeUndefined();
  const cached = getHarbours(world, unit);
  expect(getHarbours(world, unit)).toBe(cached);
  expect(cached).toEqual(harbours);
  const one = harbours[0];
  expect(burgHarbours(world, unit, one.burg)).toContainEqual(one);
  host.dispose();
}, 300_000);
