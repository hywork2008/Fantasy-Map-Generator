// The Kanto lowlands in the maps: cells and people inside the Katori inland sea and the undrained lowland of the three
// rivers, traced from the ARIC picture of the plain 1,000 years ago (docs/plan/population-japan.md §3.3).
// Its pixels are placed by five known places: x -> 139.48 + (x - 207) * 0.0024, y -> 36.19 - (y - 127) * 0.00212.
// Usage: node kanto.mjs <cells.json> ...
import { readFileSync } from "node:fs";

const place = ([x, y]) => [139.48 + (x - 207) * 0.0024, 36.19 - (y - 127) * 0.00212];
const AREAS = {
  "Katori inland sea": [[548, 145], [580, 150], [605, 185], [610, 235], [660, 245], [640, 170], [625, 95], [655, 85], [665, 200], [700, 265], [735, 320], [755, 350], [690, 300], [610, 285], [545, 295], [520, 340], [495, 295], [400, 260], [365, 215], [385, 210], [430, 245], [500, 270], [560, 240], [585, 215]],
  "Undrained river lowland": [[175, 90], [265, 70], [330, 60], [345, 150], [375, 205], [370, 300], [365, 375], [320, 380], [318, 340], [290, 260], [250, 190], [180, 140]]
};
const inside = (ring, x, y) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
for (const file of process.argv.slice(2)) {
  const { cells } = JSON.parse(readFileSync(file, "utf8"));
  const plain = cells.filter(c => c.lon > 138.9 && c.lon < 141 && c.lat > 34.9 && c.lat < 36.9 && c.h < 30);
  const show = (name, list) => {
    const sum = key => Math.round(list.reduce((t, c) => t + c[key], 0));
    console.log([name, list.length, sum("km2"), sum("pop"), sum("town"), ((sum("pop") + sum("town")) / sum("km2")).toFixed(1), JSON.stringify(Object.groupBy ? Object.fromEntries(Object.entries(Object.groupBy(list, c => c.biome)).map(([k, v]) => [k, v.length])) : {})].join("\t"));
  };
  console.log(`\n${file}\narea\tcells\tkm2\tcountry\ttown\tper km2\tbiomes`);
  show("Kanto, h < 30", plain);
  for (const [name, ring] of Object.entries(AREAS)) show(name, plain.filter(c => inside(ring.map(place), c.lon, c.lat)));
}
for (const [name, ring] of Object.entries(AREAS)) console.log(name, JSON.stringify(ring.map(place).map(p => p.map(v => Number(v.toFixed(2))))));
