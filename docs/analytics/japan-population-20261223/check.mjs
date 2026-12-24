// The end conditions of docs/plan/population-japan.md §6 for maps read by cells.mts.
// Usage: node check.mjs <cells.json> ...
import { readFileSync } from "node:fs";

// Country people of the table (src/data/japan1550.ts), thousands, and the share settled in the country.
const TABLE = { "East Ou": 1070, "West Ou": 320, "North Kanto": 960, "South Kanto": 1410, Hokuriku: 1250, Tosan: 480, Tokai: 1390, Kinki: 3780, Sanin: 360, Sanyo: 960, Shikoku: 660, "North Kyushu": 1030, "South Kyushu": 630, Ezo: 7.1 };
const COUNTRY_SHARE = 0.945;
const sum = (list, key) => list.reduce((t, c) => t + c[key], 0);
for (const file of process.argv.slice(2)) {
  const { cells } = JSON.parse(readFileSync(file, "utf8"));
  const main = cells.filter(c => c.area !== "Ezo");
  const off = Object.entries(TABLE).map(([area, people]) => [area, sum(cells.filter(c => c.area === area), "pop") / 1000 / (people * COUNTRY_SHARE) - 1]);
  const towns = main.filter(c => c.town).sort((a, b) => b.town - a.town);
  const people = sum(main, "pop") + sum(main, "town");
  const place = c => `${c.lon},${c.lat} (${c.area})`;
  console.log(`\n${file}`);
  console.log("people", Math.round(people), "towns", (sum(main, "town") / people).toFixed(3), "over 10,000", (sum(towns.filter(c => c.town >= 1e4), "town") / people).toFixed(3), "of them", towns.filter(c => c.town >= 1e4).length, "of", towns.length, "median", Math.round(towns[towns.length >> 1].town));
  console.log("country people off the table, worst", off.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3).map(([a, v]) => `${a} ${(v * 100).toFixed(1)}%`).join(", "), "| Ezo", Math.round(sum(cells.filter(c => c.area === "Ezo"), "pop")), "towns", cells.filter(c => c.area === "Ezo" && c.town).length);
  const short = main.filter(c => c.pop > c.food);
  console.log("cells with more country people than their fields feed", short.length, "of", main.filter(c => c.pop > 0).length, "people beyond", `${((100 * short.reduce((t, c) => t + c.pop - c.food, 0)) / sum(main, "pop")).toFixed(1)}%`, "in seaside cells", `${((100 * sum(main.filter(c => c.sea), "pop")) / sum(main, "pop")).toFixed(1)}%`);
  console.log("largest towns", towns.slice(0, 6).map(c => `${place(c)} ${Math.round(c.town)}`).join("; "));
  const dense = main.filter(c => c.km2 >= 150);
  console.log("most country people", [...main].sort((a, b) => b.pop - a.pop).slice(0, 4).map(c => `${place(c)} ${Math.round(c.pop)}`).join("; "));
  console.log("densest", [...dense].sort((a, b) => b.pop / b.km2 - a.pop / a.km2).slice(0, 4).map(c => `${place(c)} ${Math.round(c.pop / c.km2)}/km2`).join("; "));
  const kanto = main.filter(c => c.area.endsWith("Kanto")).sort((a, b) => b.pop / b.km2 - a.pop / a.km2);
  console.log("densest in Kanto", kanto.filter(c => c.km2 >= 150).slice(0, 5).map(c => `${c.lon},${c.lat} ${c.biome} ${Math.round(c.pop / c.km2)}`).join("; "));
}
