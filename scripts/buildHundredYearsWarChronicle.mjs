/**
 * Builds docs/data/hundred-years-war/hundred-years-war.geojson, the chronicle file the Relations history
 * dialog imports, from the CSV files beside it (docs/plan/geojson-importer.md §4.4).
 *
 *   node scripts/buildHundredYearsWarChronicle.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { csvParse } from "d3-dsv";

const DIRECTORY = path.join(import.meta.dirname, "../docs/data/hundred-years-war");
const readCsv = name => csvParse(fs.readFileSync(path.join(DIRECTORY, name), "utf8"));
const text = (ja, en) => ({ ja, en });

const towns = readCsv("towns.csv");
const burgs = Object.fromEntries(
  towns.map(t => [t.burg_key, { name: text(t.name_ja, t.name_en), lon: Number(t.lon), lat: Number(t.lat) }])
);
const states = Object.fromEntries(
  readCsv("states.csv").map(s => {
    const { lon, lat } = burgs[s.capital_key];
    return [s.state_key, { name: text(s.name_ja, s.name_en), lon, lat }];
  })
);
const events = readCsv("events.csv");

const chronicle = readCsv("phases.csv").map(phase => ({
  key: `hyw-${phase.phase}`,
  name: text(phase.name_ja, phase.name_en),
  startYear: Number(phase.start_year),
  endYear: Number(phase.end_year),
  attackerKey: phase.attacker_key,
  defenderKey: phase.defender_key,
  events: events
    .filter(event => event.phase === phase.phase)
    .map(event => {
      const [year, month, day] = event.date.split("-").map(Number);
      if (!states[event.from_key] || !states[event.to_key] || !burgs[event.to_burg_key])
        throw new Error(`${event.event_id} names a state or town that is not listed`);
      return {
        key: event.event_id.toLowerCase(),
        year,
        month,
        ...(day ? { day } : {}),
        kind: event.kind,
        fromKey: event.from_key,
        toKey: event.to_key,
        toBurgKey: event.to_burg_key,
        ...(event.relation_after ? { relationAfter: event.relation_after } : {}),
        text: text(event.text_ja, event.text_en)
      };
    })
}));

const count = chronicle.reduce((sum, war) => sum + war.events.length, 0);
if (count !== events.length) throw new Error(`${events.length - count} events belong to no phase`);

const file = path.join(DIRECTORY, "hundred-years-war.geojson");
const scenario = { targetRegionId: "europe", historicalPeriod: "lateMedieval", states, burgs, chronicle };
fs.writeFileSync(
  file,
  `${JSON.stringify({ type: "FeatureCollection", features: [], fmgScenario: scenario }, null, 2)}\n`
);
console.log(`${path.relative(process.cwd(), file)}: ${count} events`);
