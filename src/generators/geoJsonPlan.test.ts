import { describe, expect, it } from "vitest";
import { parseGeoJsonImport } from "@/io/geoJsonImport";
import { createDrawnPack } from "@/test-support/drawnPack";
import type { GeoJsonImportMapping } from "@/types/geoJsonImport";
import { planGeoJsonImport } from "./geoJsonPlan";

// Ten cells across ten degrees, so a degree is a cell.
const rows = ["~~~~~~~~~~", "~########~", "~########~", "~~~~~~~~~~"];
const map = {
  pack: createDrawnPack(rows),
  graphWidth: 100,
  graphHeight: 40,
  mapCoordinates: { lonW: 0, lonT: 10, latN: 4, latT: 4, latS: 0, lonE: 10 }
};
const box = (properties: object, west: number, south: number, east: number, north: number) => ({
  type: "Feature",
  properties,
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south]
      ]
    ]
  }
});
const point = (properties: object, lon: number, lat: number) => ({
  type: "Feature",
  properties,
  geometry: { type: "Point", coordinates: [lon, lat] }
});
function plan(features: unknown[], scenario: object = {}, mapping?: GeoJsonImportMapping) {
  const text = JSON.stringify({ type: "FeatureCollection", features, fmgScenario: scenario });
  const parsed = parseGeoJsonImport([{ name: "a", text }], mapping);
  if (!parsed.ok) throw new Error(parsed.error);
  return planGeoJsonImport(parsed.document, map);
}
const row = (owner: Uint16Array, y: number) => [...owner.slice(y * 10 + 1, y * 10 + 9)].join("");

describe("planGeoJsonImport", () => {
  const west = box({ name: "West" }, 1, 1, 5, 3);
  const east = box({ name: "East" }, 5, 1, 9, 3);

  it("keeps each province in its state and finds the state of one that names none", () => {
    const result = plan([
      west,
      east,
      box({ fmgLayer: "province", name: "Named", stateKey: "East" }, 4, 1, 7, 3),
      box({ fmgLayer: "province", name: "Found" }, 1, 1, 6, 2)
    ])!;
    const { provinces, states, report } = result;
    expect(provinces.states).toEqual([1, 0]);
    expect(row(states.owner, 1)).toBe("11112222");
    // "Named" reaches over the border but does not cross it; each then fills the rest of its state nearby.
    for (const cell of map.pack.cells.i)
      if (provinces.owner[cell]) expect(states.owner[cell]).toBe(provinces.states[provinces.owner[cell] - 1] + 1);
    expect(row(provinces.owner, 2).slice(0, 4)).toBe("2222");
    expect(row(provinces.owner, 2).slice(4, 6)).toBe("11");
    expect(report.provinces).toEqual({ placed: 2, outside: 0, leftOut: [] });
  });

  it("reports what would be placed, moved and left out", () => {
    const { report, markers } = plan(
      [
        west,
        box({ name: "Kingdom of Afar" }, 50, 50, 60, 60),
        box({ name: "At sea" }, 0.1, 0.1, 0.2, 0.2),
        point({ name: "Inland" }, 2.5, 1.5),
        point({ name: "Same cell" }, 2.6, 1.6),
        point({ name: "Gone" }, 80, 10),
        point({ name: "Battle", fmgLayer: "marker" }, 0.5, 0.5)
      ],
      { targetRegionId: "europe" }
    )!;
    expect(report).toMatchObject({
      mode: "map-coordinates",
      otherRegion: true,
      climateMoved: false,
      states: { placed: 1, outside: 1, leftOut: [{ name: "At sea", issue: "no-cells" }] },
      markers: { placed: 1, outside: 0 },
      land: 16,
      uncovered: 8
    });
    // A cell here is 111 km wide: no free one lies within 50 km of the second town.
    expect(report.towns).toMatchObject({
      placed: 1,
      outside: 1,
      issues: [{ name: "Same cell", issue: "cell-occupied" }]
    });
    expect(markers).toMatchObject([{ cell: 30 }]);
  });

  it("has no plan without degrees to go by", () => {
    const empty = parseGeoJsonImport([{ name: "a", text: '{"type":"FeatureCollection","features":[]}' }]);
    if (!empty.ok) throw new Error(empty.error);
    expect(planGeoJsonImport(empty.document, map, { mode: "earth-region" })).toBeNull();
    expect(planGeoJsonImport(empty.document, map, { mode: "fit-bounds" })).toBeNull();
  });
});
