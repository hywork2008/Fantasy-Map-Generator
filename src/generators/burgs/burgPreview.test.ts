import { afterEach, expect, it } from "vitest";
import { type WorldContext, worldContext } from "@/context/worldContext";
import type { Burg } from "@/types/models";
import { getBurgPreview } from "./burgPreview";

const shared = { ...worldContext };
afterEach(() => {
  Object.assign(worldContext, shared);
});

const burg = { i: 1, name: "Town", cell: 0, x: 0, y: 0, population: 5, group: "town" } as Burg;

/** A town where `roads` roads meet, on cell 0. */
function makeWorld(preview: string, urbanDensity: number, roads: number): WorldContext {
  const ends = Array.from({ length: roads }, (_, index) => index + 1);
  return {
    seed: "1",
    populationRate: 1000,
    urbanization: 1,
    urbanDensity,
    distanceScale: 1,
    biomesData: { keys: ["grassland"], tags: [["arable"]] },
    options: { distanceUnit: "km", burgs: { groups: [{ name: "town", preview }] } },
    grid: { cells: { temp: [15] } },
    pack: {
      features: [0, { cells: 9 }],
      cells: {
        r: [0],
        haven: [0],
        conf: [0],
        f: [1],
        g: [0],
        biomeCode: [0],
        p: [[0, 0]],
        routes: { 0: Object.fromEntries(ends.map(end => [end, end])) }
      },
      routes: ends.map(end => ({
        i: end,
        group: "roads",
        points: [
          [0, 0, 0],
          [end, 5, end]
        ]
      }))
    }
  } as unknown as WorldContext;
}

it.each(["watabou-city", "watabou-village"])("draws the %s link from the world it is given only", preview => {
  const given = makeWorld(preview, 10, 4);
  const link = () => new URL(getBurgPreview(given, burg).link as string).searchParams;
  Object.assign(worldContext, given);
  const expected = link().toString();

  // Another map is live: neither its density, its roads nor its units may show in the link.
  const other = makeWorld(preview, 1000, 0);
  Object.assign(other.options, { distanceUnit: "mi" });
  Object.assign(worldContext, other);
  expect(link().toString()).toBe(expected);
  if (preview === "watabou-city") {
    expect(link().get("gates")).toBe("4");
    expect(link().get("hub")).toBe("true");
  } else expect(link().get("tags")).not.toContain("dead end");
});
