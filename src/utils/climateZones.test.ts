import { describe, expect, it } from "vitest";
import { buildClimateZones } from "./climateZones";

/** A 1-row strip of cells 50 km apart (distanceScale 50), each 30,000 km². */
function strip(temps: number[], precs: number[], heights?: number[]) {
  const n = temps.length;
  return buildClimateZones({
    cells: {
      i: [...Array(n).keys()],
      c: [...Array(n).keys()].map(i => [i - 1, i + 1].filter(j => j >= 0 && j < n)),
      h: heights ?? new Array(n).fill(30),
      p: [...Array(n).keys()].map(i => [i, 50] as [number, number]),
      area: new Array(n).fill(12)
    },
    gridCells: { temp: temps, prec: precs },
    latN: 50,
    latT: 1,
    graphHeight: 100,
    distanceScale: 50
  });
}

describe("climate zones", () => {
  it("splits where temperature or precipitation change and keeps similar land together", () => {
    const zones = strip([10, 11, 12, 18, 18, 18], [8, 8, 8, 8, 8, 20]);
    expect([...zones.zoneByCell]).toEqual([0, 0, 0, 1, 1, 2]);
    expect(zones.neighbours).toEqual([[1], [0, 2], [1]]);
  });

  it("stops at high mountains, which then join the closest-temperature side", () => {
    const zones = strip([10, 10, 9, 10, 10], [8, 8, 8, 8, 8], [30, 30, 90, 30, 30]);
    expect(zones.zoneByCell[0]).toBe(zones.zoneByCell[1]);
    expect(zones.zoneByCell[3]).toBe(zones.zoneByCell[4]);
    expect(zones.zoneByCell[0]).not.toBe(zones.zoneByCell[3]);
    expect(zones.zoneByCell[2]).toBe(zones.zoneByCell[0]);
  });

  it("caps a zone's reach and merges zones below the minimum area", () => {
    const wide = strip(new Array(12).fill(10), new Array(12).fill(8));
    // 50 km apart: the seed reaches 250 km, six cells.
    expect([...wide.zoneByCell]).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
    // A 5,000 km² sliver of different climate merges into its neighbour.
    const smallStrip = buildClimateZones({
      cells: {
        i: [0, 1, 2],
        c: [[1], [0, 2], [1]],
        h: [30, 30, 30],
        p: [
          [0, 50],
          [1, 50],
          [2, 50]
        ],
        area: [12, 12, 2]
      },
      gridCells: { temp: [10, 10, 18], prec: [8, 8, 8] },
      latN: 50,
      latT: 1,
      graphHeight: 100,
      distanceScale: 50
    });
    expect(smallStrip.count).toBe(1);
  });
});
