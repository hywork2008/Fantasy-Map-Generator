import { describe, expect, it } from "vitest";
import type { WorldContext } from "@/context/worldContext";
import { JAPAN_ISLANDS_REGION, JAPAN_REGION } from "@/data/earthRegions";
import { JAPAN_1550_PEOPLE } from "@/data/japan1550";
import type { Burg } from "@/types/models";
import { allowsTowns, findArea, fitTownsToRegionPeople, getCellArea, isUndrainedLand } from "./earthRegionPeople";

const { north, south, west, east } = JAPAN_ISLANDS_REGION;
const PLACES = { kyoto: [135.77, 35.01], hakata: [130.4, 33.59], sapporo: [141.35, 43.06], kurihashi: [139.72, 36.05] };

/** A map of the region's window whose cells are the places above, one unit a degree. */
function mapOf(id: string, burgs: Partial<Burg>[] = [], shift = 0) {
  return {
    options: { earthRegion: { id } },
    mapCoordinates: {
      latN: north + shift,
      latS: south + shift,
      latT: north - south,
      lonW: west,
      lonE: east,
      lonT: east - west
    },
    graphWidth: east - west,
    graphHeight: north - south,
    populationRate: 1000,
    urbanization: 1,
    pack: {
      cells: {
        i: [0, 1, 2, 3],
        s: [10, 10, 10, 10],
        area: [1, 1, 1, 1],
        p: Object.values(PLACES).map(([lon, lat]) => [lon - west, north - lat])
      },
      burgs: [0, ...burgs]
    }
  } as unknown as WorldContext;
}

describe("the people of the japan-islands region", () => {
  it("adds up to the 14.3 million of 1550, Kinki the most", () => {
    const total = JAPAN_1550_PEOPLE.areas.reduce((sum, area) => sum + area.people, 0);
    expect(total).toBeGreaterThan(14.2e6);
    expect(total).toBeLessThan(14.4e6);
    expect([...JAPAN_1550_PEOPLE.areas].sort((a, b) => b.people - a.people)[0].name).toBe("Kinki");
  });

  it("puts places in their area", () => {
    const places = {
      "North Kyushu": [130.4, 33.59],
      Hokuriku: [136.65, 36.56],
      Tosan: [138.57, 35.66],
      Sanyo: [132.46, 34.4]
    };
    for (const [name, [lon, lat]] of Object.entries(places))
      expect(findArea(JAPAN_1550_PEOPLE, lon, lat).name).toBe(name);
  });

  it("applies to that region's own window alone", () => {
    expect(getCellArea(mapOf(JAPAN_ISLANDS_REGION.id), 0)?.name).toBe("Kinki");
    expect(getCellArea(mapOf(JAPAN_REGION.id), 0)).toBeUndefined();
    expect(getCellArea(mapOf(JAPAN_ISLANDS_REGION.id, [], 5), 0)).toBeUndefined();
  });

  it("founds no town in Ezo and keeps the Tone lowland wet", () => {
    const world = mapOf(JAPAN_ISLANDS_REGION.id);
    expect([0, 1, 2, 3].map(cell => allowsTowns(world, cell))).toEqual([true, true, false, true]);
    expect([0, 1, 2, 3].map(cell => isUndrainedLand(world, cell))).toEqual([false, false, false, true]);
  });

  it("gives the big towns their share, Kyoto the largest", () => {
    const burgs = [
      { i: 1, cell: 0, population: 2 },
      ...Array.from({ length: 60 }, (_, k) => ({ i: k + 2, cell: 1, population: 1 + k / 20 }))
    ];
    const world = mapOf(JAPAN_ISLANDS_REGION.id, burgs);
    fitTownsToRegionPeople(world, (burg, factor) => {
      burg.population = burg.population! * factor;
    });
    const sizes = world.pack.burgs.slice(1).map(burg => burg.population! * 1000);
    expect(sizes[0]).toBeCloseTo(100_000, 0);
    expect(Math.max(...sizes)).toBeCloseTo(100_000, 0);
    const big = sizes.filter(size => size >= 10_000).reduce((sum, size) => sum + size, 0);
    const people = JAPAN_1550_PEOPLE.areas.reduce((sum, area) => sum + area.people, 0);
    expect(big / people).toBeGreaterThan(0.045);
    expect(big / people).toBeLessThan(0.055);
  });

  it("sizes equal towns by the people of the area around them", () => {
    const burgs = [0, ...Array(40).fill(1), ...Array(40).fill(3)].map((cell, k) => ({ i: k + 1, cell, population: 2 }));
    const world = mapOf(JAPAN_ISLANDS_REGION.id, burgs);
    fitTownsToRegionPeople(world, (burg, factor) => {
      burg.population = burg.population! * factor;
    });
    const [hakata, kurihashi] = [world.pack.burgs[2].population!, world.pack.burgs[42].population!];
    expect(kurihashi).toBeLessThan(100);
    expect(kurihashi / hakata).toBeCloseTo(getCellArea(world, 3)!.people / getCellArea(world, 1)!.people, 5);
  });
});
