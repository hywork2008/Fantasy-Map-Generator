import { describe, expect, it } from "vitest";
import type { GeoJsonDocument, GeoJsonImportFile, GeoJsonImportMapping } from "@/types/geoJsonImport";
import { readStateForm, splitTitledName } from "./geoJsonFeatureNames";
import { parseGeoJsonImport } from "./geoJsonImport";

const ring = (lon: number, lat: number) => [
  [lon, lat],
  [lon + 1, lat],
  [lon + 1, lat + 1],
  [lon, lat]
];
const polygon = (properties: object, lon = 0, lat = 0) => ({
  type: "Feature",
  properties,
  geometry: { type: "Polygon", coordinates: [ring(lon, lat)] }
});
const point = (properties: object, coordinates: unknown = [2, 48]) => ({
  type: "Feature",
  properties,
  geometry: { type: "Point", coordinates }
});
const file = (features: unknown[], root: object = {}, name = "a.geojson"): GeoJsonImportFile => ({
  name,
  text: JSON.stringify({ type: "FeatureCollection", features, ...root })
});
function read(files: GeoJsonImportFile | GeoJsonImportFile[], mapping?: GeoJsonImportMapping): GeoJsonDocument {
  const result = parseGeoJsonImport([files].flat(), mapping);
  if (!result.ok) throw new Error(result.error);
  return result.document;
}
const issueCodes = (document: GeoJsonDocument) =>
  document.issues.map(({ code, feature, detail }) => [code, feature, detail]);

describe("parseGeoJsonImport", () => {
  it("reads the importer's own properties and joins files in any order", () => {
    const towns = file([
      point({ key: "paris", name: "Paris", stateKey: "fr", population: 200000, walls: true, port: false }),
      point({ key: "london", name: "London", stateKey: "England", provinceKey: "essex", fmgPopulation: 9.5 })
    ]);
    const areas = file(
      [
        polygon({ key: "fr", name: "Kingdom of France", color: "#0000ff", capitalKey: "paris", lock: true }),
        polygon({ key: "en", name: "England", formName: "Republic", capitalName: "London", type: "Naval" }),
        polygon({ fmgLayer: "province", key: "essex", name: "County of Essex", stateKey: "en" }),
        point({ fmgLayer: "marker", name: "Crécy", type: "battlefields", legend: "1346" })
      ],
      {
        fmgScenario: {
          year: 1337,
          historicalPeriod: "lateMedieval",
          targetRegionId: "europe",
          diplomacy: [{ a: "en", b: "Kingdom of France", relation: "Enemy" }]
        }
      },
      "b.geojson"
    );
    const document = read([towns, areas]);
    expect(document.issues).toEqual([]);
    expect(document).toMatchObject({ year: 1337, historicalPeriod: "lateMedieval", targetRegionId: "europe" });
    expect(document.states).toMatchObject([
      { name: "France", formName: "Kingdom", fullName: "Kingdom of France", form: "Monarchy", capital: 0, lock: true },
      { name: "England", form: "Republic", capital: 1, type: "Naval" }
    ]);
    expect(document.provinces).toMatchObject([{ name: "Essex", state: 1 }]);
    expect(document.towns).toMatchObject([
      { state: 0, capital: true, population: 200000, port: false, facilities: { walls: true } },
      { state: 1, capital: true, province: 0, fmgPopulation: 9.5, facilities: {} }
    ]);
    expect(document.markers).toMatchObject([{ name: "Crécy", legend: "1346" }]);
    expect(document.relations).toEqual([{ a: 1, b: 0, relation: "Enemy" }]);
  });

  it("understands Cliopatria: years, relations, summing records and realms", () => {
    const record = (Name: string, more: object = {}, lon = 0) =>
      polygon({ Name, FromYear: 1333, ToYear: 1343, Type: "POLITY", Components: "", MemberOf: "", ...more }, lon);
    const crs = { type: "name", properties: { name: "urn:ogc:def:crs:OGC:1.3:CRS84" } };
    const source = file(
      [
        record("(Kingdom of France)", { Components: "Kingdom of France;Duchy of Brittany" }),
        record("Kingdom of France", { MemberOf: "(Kingdom of France)" }),
        record("Duchy of Brittany", { MemberOf: "(Kingdom of France)" }),
        record("Duchy of Brittany", { FromYear: 1344, ToYear: 1400 }),
        record("Kingdom of Bohemia", { MemberOf: "(Holy Roman Empire);(Kingdom of Bohemia)" }),
        record("(A nominally subject to B)", { Type: "RELATION" })
      ],
      { crs }
    );
    const document = read(source, { targetYear: 1337 });
    expect(document.states.map(({ name }) => name)).toEqual(["France", "Brittany", "Bohemia"]);
    expect(document.filtered).toEqual({ year: 1, type: 1, composite: 1 });
    expect(document.relations).toEqual([{ a: 1, b: 0, relation: "Vassal" }]);
    expect(document.issues).toEqual([]);
    expect(issueCodes(read(source)).map(([code]) => code)).toEqual(["year-needed"]);
    expect(read(source, { targetYear: 1337, memberOfAsVassal: false }).relations).toEqual([]);
    const relations = read(source, { targetYear: 1337, typeFilter: { field: "Type", values: ["RELATION"] } });
    expect(relations.states).toHaveLength(1);
  });

  it("joins the areas of one name unless told not to, and never the towns", () => {
    const source = file([
      polygon({ name: "Genoa" }),
      polygon({ name: "Genoa" }, 5),
      point({ name: "Newtown" }),
      point({ name: "Newtown" }, [3, 50])
    ]);
    expect(read(source).states).toMatchObject([{ key: "Genoa", polygons: { length: 2 } }]);
    expect(read(source, { mergeByName: false }).states.map(({ key }) => key)).toEqual(["Genoa", "Genoa-2"]);
    expect(read(source).towns.map(({ key }) => key)).toEqual(["Newtown", "Newtown-2"]);
  });

  it("uses the aliases and the layer given for a file", () => {
    const areas = {
      ...file([polygon({ shire: "Kent", owner: "England" }), polygon({ fmgLayer: "state", name: "England" })])
    };
    const document = read({ ...areas, layer: "province" }, { aliases: { name: ["shire"], stateKey: ["owner"] } });
    expect(document.provinces).toMatchObject([{ name: "Kent", state: 0 }]);
    expect(document.states).toMatchObject([{ name: "England" }]);
  });

  it("leaves out and reports what it cannot use, and keeps the rest", () => {
    const line = { type: "Feature", properties: { name: "Road" }, geometry: { type: "LineString", coordinates: [] } };
    const document = read(
      file(
        [
          point({ name: "Nowhere" }, [2, 480]),
          line,
          polygon({}),
          polygon({ name: "Franks", fmgLayer: "culture" }),
          { type: "Feature", properties: null, geometry: null },
          point({ name: "Lille", stateKey: "Flanders", population: -5, walls: "yes" }),
          polygon({ name: "Ghent", capitalKey: "gent", color: "red" }),
          "not a feature"
        ],
        { fmgScenario: { year: "1337", diplomacy: [{ a: "Ghent", b: "Ghent", relation: "Foe" }] } }
      )
    );
    expect(issueCodes(document)).toEqual([
      ["invalid-scenario", undefined, "year"],
      ["invalid-geometry", 0, "Nowhere"],
      ["unsupported-geometry", 1, "Road"],
      ["missing-name", 2, undefined],
      ["unsupported-layer", 3, "culture"],
      ["invalid-geometry", 4, undefined],
      ["invalid-property", 5, "population"],
      ["invalid-property", 5, "walls"],
      ["invalid-property", 6, "color"],
      ["invalid-geometry", 7, undefined],
      ["unknown-state", 5, "Flanders"],
      ["unknown-capital", 6, "gent"],
      ["invalid-scenario", undefined, "diplomacy[0]"]
    ]);
    expect(document.states).toHaveLength(1);
    expect(document.towns).toMatchObject([{ name: "Lille", population: undefined, facilities: {} }]);
  });

  it("lets no markup through in names and notes, which the map writes as HTML", () => {
    const { states, markers } = read(
      file([
        polygon({ name: '<img src="x" onerror="alert(1)">Bosnia & Hum' }),
        point({ fmgLayer: "marker", name: "Crécy", legend: "<script>alert(1)</script> won & lost" })
      ])
    );
    expect(states[0].name).toBe("img src='x' onerror='alert(1)'Bosnia & Hum");
    expect(markers[0].legend).toBe("&lt;script&gt;alert(1)&lt;/script&gt; won &amp; lost");
  });

  it("refuses a file that is no GeoJSON in degrees", () => {
    const parse = (text: string) => parseGeoJsonImport([{ name: "x", text }]);
    expect(parse("{")).toEqual({ ok: false, error: "invalid-json", file: "x" });
    expect(parse('{"type":"Topology"}')).toMatchObject({ error: "not-geojson" });
    const crs = { type: "name", properties: { name: "EPSG:3857" } };
    expect(parseGeoJsonImport([file([], { crs })])).toMatchObject({ error: "unsupported-crs" });
  });
});

describe("state names", () => {
  it("splits a title from the name and tells the government", () => {
    expect(splitTitledName("Free County of Burgundy")).toMatchObject({ name: "Burgundy", formName: "Free County" });
    expect(splitTitledName("Teutonic Order")).toEqual({ name: "Teutonic Order" });
    expect(splitTitledName("Isle of Man")).toEqual({ name: "Isle of Man" });
    const forms = [
      "Kingdom of France",
      "Republic of Venice",
      "Papal States",
      "Swiss Confederation",
      "Holy Roman Empire Minor States"
    ];
    expect(forms.map(name => readStateForm(undefined, name))).toEqual([
      "Monarchy",
      "Republic",
      "Theocracy",
      "Union",
      "Union"
    ]);
    expect(readStateForm("monarchy", "Novgorod Republic")).toBe("Monarchy");
  });
});
