// People by region against Kito's 1600 estimates and the 1598 survey (docs/plan/population-japan.md §3).
// Cells are put into today's prefectures (nearest within 0.3 degrees for shore cells) and those into regions.
// Usage: node regions.mjs <prefectures.geojson> <cells.json> ...
import { readFileSync } from "node:fs";

// Kito 1996 for 1600 (people) and the 1598 survey (koku), old provinces summed to the prefecture groups used here:
// Tango and Tajima with Kinki, Hida with Tokai.
const REGIONS = {
  "East Ou": [[2, 3, 4, 7], ["陸奥"]], "West Ou": [[5, 6], ["出羽"]],
  "North Kanto": [[8, 9, 10], ["上野", "下野", "常陸"]], "South Kanto": [[11, 12, 13, 14], ["武蔵", "相模", "上総", "下総", "安房"]],
  Hokuriku: [[15, 16, 17, 18], ["佐渡", "越後", "越中", "能登", "加賀", "越前", "若狭"]], Tosan: [[19, 20], ["甲斐", "信濃"]],
  Tokai: [[21, 22, 23], ["伊豆", "駿河", "遠江", "三河", "尾張", "美濃", "飛騨"]],
  Kinki: [[24, 25, 26, 27, 28, 29, 30], ["山城", "大和", "河内", "和泉", "摂津", "近江", "伊賀", "伊勢", "志摩", "紀伊", "淡路", "播磨", "丹波", "丹後", "但馬"]],
  Sanin: [[31, 32], ["因幡", "伯耆", "隠岐", "出雲", "石見"]], Sanyo: [[33, 34, 35], ["美作", "備前", "備中", "備後", "安芸", "周防", "長門"]],
  Shikoku: [[36, 37, 38, 39], ["阿波", "讃岐", "伊予", "土佐"]], "North Kyushu": [[40, 41, 42, 44], ["筑前", "筑後", "肥前", "壱岐", "対馬", "豊前", "豊後"]],
  "South Kyushu": [[43, 45, 46], ["肥後", "日向", "大隅", "薩摩"]], Hokkaido: [[1], []]
};
const [geo, provinces, ...files] = process.argv.slice(2);
// Province rows of the Japanese Wikipedia table (raw wikitext): koku of 1598 and Kito's 1600 people.
const source = {};
for (const line of readFileSync(provinces, "utf8").split("\n")) {
  const name = line.match(/^\|align=left\|(?:&nbsp;)+\[\[[^\]|]*\|([^\]]+)\]\]/)?.[1];
  if (!name) continue;
  const columns = line.split("||").map(c => Number(c.replace(/\{\{.*?\}\}.*/g, "").replace(/['|,\s]/g, "")));
  if (columns.length > 12 && !source[name]) source[name] = { koku: columns[6], people: columns.at(-1) };
}
const prefectures = JSON.parse(readFileSync(geo, "utf8")).features.map(f => {
  const rings = (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).map(p => p[0]);
  return { id: f.properties.id, rings };
});
const inside = (ring, x, y) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const prefectureOf = ({ lon, lat }) => {
  for (const p of prefectures) if (p.rings.some(ring => inside(ring, lon, lat))) return p.id;
  let best = 0, least = 0.3 ** 2;
  for (const p of prefectures) for (const ring of p.rings) for (const [x, y] of ring) {
    const d = (x - lon) ** 2 + (y - lat) ** 2;
    if (d < least) [least, best] = [d, p.id];
  }
  return best;
};
const total = Object.entries(REGIONS).reduce((t, [, [, names]]) => { for (const n of names) { t.people += source[n]?.people || 0; t.koku += source[n]?.koku || 0; if (!source[n]) console.error("no", n); } return t; }, { people: 0, koku: 0 });
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) : "-");
for (const file of files) {
  const { cells } = JSON.parse(readFileSync(file, "utf8"));
  for (const c of cells) c.prefecture = prefectureOf(c);
  const sum = (list, key) => list.reduce((t, c) => t + c[key], 0);
  const main = cells.filter(c => c.prefecture !== 1);
  const people = sum(main, "pop") + sum(main, "town");
  console.log(`\n${file}: main people ${Math.round(people)}, unassigned cells ${cells.filter(c => !c.prefecture).length}`);
  console.log("region\tkm2\tshare%\tKito%\tkoku%\tper km2\ttown%\tfield/arable%\tterrain\tfood\tother (1000 people)");
  for (const [name, [ids, names]] of Object.entries(REGIONS)) {
    const list = cells.filter(c => ids.includes(c.prefecture));
    const own = sum(list, "pop") + sum(list, "town");
    const k = names.reduce((t, n) => ({ people: t.people + source[n].people, koku: t.koku + source[n].koku }), { people: 0, koku: 0 });
    console.log([name, Math.round(sum(list, "km2")), pct(own, people), pct(k.people, total.people), pct(k.koku, total.koku), (own / sum(list, "km2")).toFixed(1), pct(sum(list, "town"), own), pct(sum(list, "fieldHa"), sum(list, "arableHa")), ...["terrain", "food", "other"].map(key => Math.round(sum(list, key) / 1000))].join("\t"));
  }
  console.log("\nheight\tkm2%\tcountry people%\tarable%\tper km2\tkg/ha");
  for (const [lo, hi] of [[20, 22], [22, 25], [25, 30], [30, 37], [37, 44], [44, 60], [60, 101]]) {
    const list = main.filter(c => c.h >= lo && c.h < hi);
    console.log([`${lo}-${hi - 1}`, pct(sum(list, "km2"), sum(main, "km2")), pct(sum(list, "pop"), sum(main, "pop")), pct(sum(list, "arableHa"), sum(main, "arableHa")), (sum(list, "pop") / sum(list, "km2")).toFixed(1), Math.round(list.reduce((t, c) => t + c.kgHa * c.arableHa, 0) / sum(list, "arableHa"))].join("\t"));
  }
}
