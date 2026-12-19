// Year-3 (months 25-36) Salt buying and selling of the markets, from saltProbe.mts output.
// Usage: node <this> <salt.jsonl> [fromMonth] [toMonth]
import { readFileSync } from "node:fs";

const lines = readFileSync(process.argv[2], "utf8").trim().split("\n").map(l => JSON.parse(l));
const from = Number(process.argv[3] ?? 25);
const to = Number(process.argv[4] ?? 36);
const rows = lines.slice(1).filter(r => r.month >= from && r.month <= to);
const ship = {};
const led = {};
const ch = {};
const ev = {};
for (const r of rows) {
  for (const [k, v] of Object.entries(r.shipments)) {
    const s = (ship[k] ??= { n: 0, bags: 0, wholesale: 0, freight: 0 });
    for (const f of Object.keys(s)) s[f] += v[f];
  }
  for (const [k, v] of Object.entries(r.ledgers)) led[k] = (led[k] ?? 0) + v;
  for (const [k, v] of Object.entries(r.channels)) ch[k] = (ch[k] ?? 0) + v;
  for (const [k, [a, u]] of Object.entries(r.goodEvents)) {
    ev[k] ??= [0, 0];
    ev[k][0] += a;
    ev[k][1] += u;
  }
}
const f = v => Math.round(v);
const p = v => v.toFixed(4);
console.log("shipments (kind|markets: n, bags, wholesale/bag, freight/bag, landed/bag)");
for (const [k, s] of Object.entries(ship))
  console.log(`  ${k}: ${s.n}, ${f(s.bags)}, ${p(s.wholesale / s.bags)}, ${p(s.freight / s.bags)}, ${p((s.wholesale + s.freight) / s.bags)}`);
const crossCost = Object.entries(ship)
  .filter(([k]) => k.endsWith("cross"))
  .reduce((t, [, s]) => t + s.wholesale + s.freight, 0);
const allCost = Object.values(ship).reduce((t, s) => t + s.wholesale + s.freight, 0);
const allBags = Object.values(ship).reduce((t, s) => t + s.bags, 0);
console.log(`  all: bags ${f(allBags)}, paid ${f(allCost)} (cross ${f(crossCost)}), per bag ${p(allCost / allBags)}`);
console.log(
  `sales: household paid ${f(led.householdPaid)} (tax ${f(led.tax)}) for ${f(led.householdBags)} bags = ${p((led.householdPaid - led.tax) / led.householdBags)}/bag to market; livestock ${f(led.livestockPaid)} for ${f(led.livestockBags)} = ${p(led.livestockPaid / led.livestockBags)}/bag; unmet household ${f(led.unmetHousehold)}`
);
console.log("market channels:", Object.entries(ch).map(([k, v]) => `${k} ${f(v)}`).join("; "));
console.log("good events:", Object.entries(ev).map(([k, [a, u]]) => `${k} ${f(a)} / ${f(u)} = ${p(a / u)}`).join("; "));
// Stock against monthly sales, and price against reference, at the window's end and over the window.
const end = rows.at(-1);
const start = lines[from - 1];
const monthlyBags = (led.householdBags + led.livestockBags + (ev["market.burgPurchase"]?.[1] ?? 0)) / rows.length;
const stock = m => m.markets.reduce((t, x) => t + x.stock, 0);
console.log(`stock: ${f(stock(start))} -> ${f(stock(end))} bags; months of sales held at end ${(stock(end) / monthlyBags).toFixed(1)}`);
let below = 0;
let n = 0;
let wSell = 0;
let wLanded = 0;
let wBags = 0;
for (const r of rows)
  for (const m of r.markets) {
    n++;
    if (m.landed > 0 && m.price < m.landed) below++;
    wSell += m.price * m.stock;
    wLanded += (m.landed || m.reference) * m.stock;
    wBags += m.stock;
  }
console.log(`market-months with price below landed cost: ${below}/${n}; stock-weighted price ${p(wSell / wBags)} vs landed/reference ${p(wLanded / wBags)}`);
console.log(
  `payable ${f(start.markets.reduce((t, m) => t + m.payable, 0))} -> ${f(end.markets.reduce((t, m) => t + m.payable, 0))}; livestock receivable ${f(start.markets.reduce((t, m) => t + m.livestockReceivable, 0))} -> ${f(end.markets.reduce((t, m) => t + m.livestockReceivable, 0))}`
);
const works = end.works;
console.log(
  `works (month ${end.month}): output ${f(works.reduce((t, w) => t + w.output, 0))}, unit cost ${p(works.reduce((t, w) => t + w.wages + w.fuel, 0) / works.reduce((t, w) => t + w.output, 0))}`
);
