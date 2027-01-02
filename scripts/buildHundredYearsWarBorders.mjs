/**
 * Builds the GeoJSON file that puts the Europe of one year of the Hundred Years' War on the map `europe`:
 * borders from Cliopatria (CC BY 4.0), corrected by the CSV files of docs/data/hundred-years-war, with the towns,
 * relations and chronicle kept there (docs/plan/geojson-importer.md §8.1, Phase G4).
 *
 *   node scripts/buildHundredYearsWarBorders.mjs <cliopatria.geojson> [--year 1337] [--out <file>]
 *
 * Cliopatria itself is not in the repository: see sources.csv for the release used.
 */
import fs from "node:fs";
import path from "node:path";
import { csvParse } from "d3-dsv";

const ROOT = path.join(import.meta.dirname, "..");
const DATA = path.join(ROOT, "docs/data/hundred-years-war");
/** The map's window (EUROPE_REGION in src/data/earthRegions.ts). */
const WINDOW = { west: -11.5, east: 47.5, south: 34, north: 71.5 };
/** Towns are moved this far at most by the importer (`maxBurgSnapKm`). */
const SEAT_LIMIT_KM = 50;
const KM_PER_DEGREE = 111.2;
const LAST_YEAR_BEFORE_PLAGUE = 1347;

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? fallback : args.splice(at, 2)[1];
};
const year = Number(option("year", "1337"));
const out = path.resolve(option("out", path.join(DATA, `borders-${year}.geojson`)));
const [source] = args;
if (!source || !Number.isInteger(year)) {
  console.error("Usage: node scripts/buildHundredYearsWarBorders.mjs <cliopatria.geojson> [--year 1337] [--out <file>]");
  process.exit(1);
}

const readCsv = name => csvParse(fs.readFileSync(path.join(DATA, name), "utf8"));
const isOfYear = (from, to) => (!from || Number(from) <= year) && (!to || year <= Number(to));
const round = value => Math.round(value * 1000) / 1000;

const overlapsWindow = ([outline]) => {
  const lons = outline.map(([lon]) => lon);
  const lats = outline.map(([, lat]) => lat);
  return (
    Math.max(...lons) > WINDOW.west &&
    Math.min(...lons) < WINDOW.east &&
    Math.max(...lats) > WINDOW.south &&
    Math.min(...lats) < WINDOW.north
  );
};

function isInRing(ring, lon, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i], ring[j]];
    if (ay > lat !== by > lat && lon < ((bx - ax) * (lat - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Kilometres from a place to an area; 0 within it. */
function distanceKm(polygons, lon, lat) {
  const [kmX, kmY] = [KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180), KM_PER_DEGREE];
  let best = Infinity;
  for (const [outline, ...holes] of polygons) {
    if (isInRing(outline, lon, lat) && !holes.some(hole => isInRing(hole, lon, lat))) return 0;
    outline.forEach(([bx, by], i) => {
      const [ax, ay] = outline[(i || outline.length) - 1];
      const [dx, dy] = [(bx - ax) * kmX, (by - ay) * kmY];
      const [px, py] = [(lon - ax) * kmX, (lat - ay) * kmY];
      const along = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(px - along * dx, py - along * dy));
    });
  }
  return best;
}

const counts = Map.groupBy(readCsv("populations.csv"), row => row.burg_key);

/**
 * People of a town in the year, or undefined when the sources do not reach it. The Black Death parts the counts of
 * 1300 and 1400: up to 1347 the first holds, then the second. Later years lie between two counts, at a steady rate.
 */
function populationOf(key) {
  const rows = (counts.get(key) ?? []).map(row => ({ year: Number(row.year), people: Number(row.inhabitants) }));
  const at = year <= LAST_YEAR_BEFORE_PLAGUE ? 1300 : Math.max(year, 1400);
  const before = rows.filter(row => row.year <= at).sort((a, b) => b.year - a.year)[0];
  const after = rows.filter(row => row.year >= at).sort((a, b) => a.year - b.year)[0];
  if (!before || !after) return undefined;
  const share = after.year === before.year ? 0 : (at - before.year) / (after.year - before.year);
  return Math.round((before.people * (after.people / before.people) ** share) / 100) * 100;
}

const towns = new Map([...readCsv("towns.csv"), ...readCsv("seats.csv")].map(town => [town.burg_key, town]));
const corrections = readCsv("polities.csv").filter(row => isOfYear(row.from_year, row.to_year));
const correctionOf = new Map(corrections.map(row => [row.cliopatria_name, row]));
if (correctionOf.size !== corrections.length) throw new Error(`polities.csv corrects a polity twice in ${year}`);

const states = new Map();
for (const { properties, geometry } of JSON.parse(fs.readFileSync(source, "utf8")).features) {
  const { Name, Type, Components, MemberOf, FromYear, ToYear } = properties;
  // Relations and records that sum up others would lie over the states they hold.
  if (Type !== "POLITY" || Components || year < FromYear || year > ToYear) continue;
  const polygons = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates)
    .filter(overlapsWindow)
    .map(rings => rings.map(ring => ring.map(([lon, lat]) => [round(lon), round(lat)])));
  if (!polygons.length) continue;
  const correction = correctionOf.get(Name);
  const name = correction?.name || Name;
  const member = correction?.member_of === "-" ? "" : correction?.member_of || MemberOf;
  const state = states.get(name) ?? { polygons: [], properties: { fmgLayer: "state", name } };
  state.polygons.push(...polygons);
  if (member) state.properties.MemberOf ??= member;
  if (correction?.capital_key) state.properties.capitalKey = correction.capital_key;
  if (correction?.culture_key) state.properties.cultureKey = correction.culture_key;
  states.set(name, state);
}

const problems = [...counts.keys()].filter(key => !towns.has(key)).map(key => `populations.csv names ${key}`);
for (const [name, { polygons, properties }] of states) {
  if (!properties.capitalKey) continue;
  const seat = towns.get(properties.capitalKey);
  if (!seat) throw new Error(`${name} has an unknown capital ${properties.capitalKey}`);
  const km = distanceKm(polygons, Number(seat.lon), Number(seat.lat));
  if (km > SEAT_LIMIT_KM) problems.push(`${seat.name_en} is ${Math.round(km)} km from ${name}`);
}
const diplomacy = readCsv("relations.csv")
  .filter(row => Number(row.year) === year)
  .map(({ a, b, relation }) => {
    for (const name of [a, b]) if (!states.has(name)) problems.push(`relations.csv names ${name}, absent in ${year}`);
    return { a, b, relation };
  });
if (problems.length) throw new Error(problems.join("\n"));

const { fmgScenario } = JSON.parse(fs.readFileSync(path.join(DATA, "hundred-years-war.geojson"), "utf8"));
const collection = {
  type: "FeatureCollection",
  features: [
    ...[...states.values()].map(({ polygons, properties }) => ({
      type: "Feature",
      properties,
      geometry: { type: "MultiPolygon", coordinates: polygons }
    })),
    ...[...towns.values()].map(town => ({
      type: "Feature",
      properties: {
        fmgLayer: "burg",
        key: town.burg_key,
        name: town.name_en,
        population: populationOf(town.burg_key)
      },
      geometry: { type: "Point", coordinates: [Number(town.lon), Number(town.lat)] }
    }))
  ],
  fmgScenario: {
    ...fmgScenario,
    year,
    attribution:
      "Borders: Cliopatria v0.2.2, Seshat Global History Databank (CC BY 4.0), changed: one year, names corrected, " +
      "coordinates rounded. Places: Wikidata (CC0 1.0). Town populations: E. Buringh (CC0 1.0); M. Bosker, E. Buringh and " +
      "J. L. van Zanden (CC0 1.0).",
    diplomacy
  }
};
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(collection)}\n`);
console.log(
  `${path.relative(process.cwd(), out)}: ${states.size} states, ${towns.size} towns (${collection.features.filter(({ properties }) => properties.population).length} with people), ${diplomacy.length} relations, ` +
    `${Math.round(fs.statSync(out).size / 1024)} KB`
);
const unlisted = [...states.keys()].filter(name => !corrections.some(row => (row.name || row.cliopatria_name) === name));
if (unlisted.length) console.log(`Without a row in polities.csv: ${unlisted.join(", ")}`);
