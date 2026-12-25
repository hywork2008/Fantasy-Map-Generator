// Ingots by region of their works, foreign iron and the Kanto's price, year 3. Usage: node regions.mjs <probe.jsonl> ...
import { readFileSync } from "node:fs";
const regionOf = ([lon, lat]) => (lat > 41.4 ? "Hokkaido" : lat > 36.95 ? "Tohoku and Echigo" : lon < 131.9 ? "Kyushu" : lon < 134.7 && lat > 34.3 ? "Chugoku" : "elsewhere");
for (const file of process.argv.slice(2)) {
  const row = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line)).find(r => r.year === 3);
  const made = {};
  for (const w of row.works) made[regionOf(w.at)] = (made[regionOf(w.at)] ?? 0) + (w.ingots ?? 0);
  const total = Object.values(made).reduce((a, b) => a + b, 0);
  const abroad = row.markets.reduce((sum, m) => sum + (m["source:stapleImport"] ?? 0), 0);
  console.log(file.split("/").at(-1), `made ${total.toFixed(0)} t`, Object.entries(made).map(([k, v]) => `${k} ${((100 * v) / total).toFixed(0)}%`).join(", "), `| abroad ${abroad.toFixed(0)} t`, "| people", row.people);
}
