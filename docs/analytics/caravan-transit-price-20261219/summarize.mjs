// Summarises transitProbe.mts output: who bore the importer's price moving while cargo was on the road.
// Usage: node <this> <transit.jsonl>
import { readFileSync } from "node:fs";

const lines = readFileSync(process.argv[2], "utf8").trim().split("\n").map(line => JSON.parse(line));
const goods = new Map(lines[0].goods.map(good => [good.i, good]));
const rows = lines.slice(1);
// Deal ids restart every trade pass: match a settlement to the latest booking of the same deal id, route and good
// made on or before its day.
const booked = new Map();
for (const row of rows)
  for (const b of row.bookings) {
    const key = `${b.dealId}|${b.from}|${b.to}|${b.goodId}`;
    if (!booked.has(key)) booked.set(key, []);
    booked.get(key).push(b);
  }
const bookingOf = s => {
  const list = booked.get(`${s.dealId}|${s.sellerId}|${s.buyerId}|${s.goodId}`) ?? [];
  let best;
  for (const b of list) if (b.day <= s.day && (!best || b.day >= best.day)) best = b;
  return best;
};

const blank = () => ({ items: 0, units: 0, locked: 0, paid: 0, losses: 0, lossAmount: 0, misread: 0, drift: 0, days: 0 });
const total = { ordered: blank(), pushed: blank() };
const byGood = new Map();
const byHalf = new Map();
const arrivalMonth = new Map();
let unmatched = 0;
let lost = 0;
for (const row of rows) {
  for (const s of row.settlements) {
    if (s.outcome === "lost") {
      lost++;
      continue;
    }
    const b = bookingOf(s);
    if (!b) {
      unmatched++;
      continue;
    }
    const kind = s.orderedByImporter ? "ordered" : "pushed";
    const paid = s.units * s.paidUnitPrice;
    // The importer's price change between booking and arrival, on the units that arrived.
    const drift = b.destPrice !== undefined && s.arrivalUnitPrice !== undefined ? (s.arrivalUnitPrice - b.destPrice) * s.units : 0;
    // The house's reading at booking against the importer's real price that day.
    const misread = b.destPrice !== undefined && b.saleUnitPrice !== undefined ? (b.saleUnitPrice - b.destPrice) * s.units : 0;
    const add = target => {
      target.items++;
      target.units += s.units;
      target.locked += s.lockedCapital;
      target.paid += paid;
      if (paid < s.lockedCapital) {
        target.losses++;
        target.lossAmount += s.lockedCapital - paid;
      }
      target.drift += drift;
      target.misread += misread;
      target.days += s.day - b.day;
    };
    add(total[kind]);
    const goodKey = `${goods.get(s.goodId)?.name ?? s.goodId}|${kind}`;
    if (!byGood.has(goodKey)) byGood.set(goodKey, blank());
    add(byGood.get(goodKey));
    const half = `${Math.ceil(row.month / 6) * 6 - 5}-${Math.ceil(row.month / 6) * 6}|${kind}`;
    if (!byHalf.has(half)) byHalf.set(half, blank());
    add(byHalf.get(half));
    const mk = `${row.month}`;
    arrivalMonth.set(mk, (arrivalMonth.get(mk) ?? 0) + 1);
  }
}
const fmt = t =>
  `${t.items}件 元手${t.locked.toFixed(0)} 払い${t.paid.toFixed(0)} 利${t.locked ? ((t.paid / t.locked - 1) * 100).toFixed(1) : "-"}% 損${t.losses}件(${t.items ? ((t.losses / t.items) * 100).toFixed(0) : 0}%)/${t.lossAmount.toFixed(0)} 読み違い${t.misread.toFixed(0)} 道中の値動き${t.drift.toFixed(0)} 平均${t.items ? (t.days / t.items).toFixed(0) : 0}日`;
console.log(`file ${process.argv[2]} months ${rows.length} lost ${lost} unmatched ${unmatched}`);
console.log("ordered:", fmt(total.ordered));
console.log("pushed :", fmt(total.pushed));
console.log("-- half-years");
for (const [k, v] of [...byHalf].sort((a, b) => Number(a[0].split("-")[0]) - Number(b[0].split("-")[0]) || a[0].localeCompare(b[0]))) console.log(k, fmt(v));
console.log("-- goods by loss amount (top 12)");
for (const [k, v] of [...byGood].sort((a, b) => b[1].lossAmount - a[1].lossAmount).slice(0, 12)) console.log(k, fmt(v));
// Markets' cash and the houses' capital: lowest at the end, and how many fell below 5% of their start.
const first = new Map(rows[0].markets.map(m => [m.i, m]));
const last = rows.at(-1).markets;
const low = last.filter(m => (first.get(m.i)?.cash ?? 0) > 0 && m.cash < 0.05 * first.get(m.i).cash);
const lowCap = last.filter(m => (first.get(m.i)?.capital ?? 0) > 0 && m.capital < 0.05 * first.get(m.i).capital);
const sum = (list, key) => list.reduce((t, m) => t + (m[key] ?? 0), 0);
console.log(`-- markets: cash ${sum(rows[0].markets, "cash").toFixed(0)} -> ${sum(last, "cash").toFixed(0)}, house capital ${sum(rows[0].markets, "capital").toFixed(0)} -> ${sum(last, "capital").toFixed(0)}, locked ${sum(last, "locked").toFixed(0)}`);
console.log(`   cash below 5% of month 1: ${low.length} [${low.map(m => m.i).join(",")}]; capital below 5%: ${lowCap.length} [${lowCap.map(m => m.i).join(",")}]`);
