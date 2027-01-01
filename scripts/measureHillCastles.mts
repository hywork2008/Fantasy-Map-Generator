#!/usr/bin/env -S npx tsx
/**
 * Measure the wards (kuruwa) and ridge ditches (horikiri) of the Japanese hill castles among the reference castles
 * (docs/plan/ce-meshless-japanese-hill-castles.md §3).
 *
 * Each castle of src/city-editor/data/references/castles/index.json with a `spine` (its ridge, traced on the hillshade
 * in local metres) is read on its baked lattice: a ward is level ground near the spine that falls away around it, a
 * ditch a dip of the spine's own crest between two higher lips.
 *
 * Usage: npx tsx scripts/measureHillCastles.mts [--out docs/analytics/<name>.json]
 */
import fs from "node:fs";
import path from "node:path";

type Point = [number, number];
interface Castle {
  id: string;
  spine?: Point[];
}

const DIR = path.resolve(import.meta.dirname, "../src/city-editor/data/references/castles");
/** Ground flatter than this is a ward's floor; a ward takes at least this much. */
const FLOOR_SLOPE = 0.2;
const WARD_AREA_M2 = [150, 12000] as const;
/** A ward's middle lies this near the spine. */
const SPINE_REACH_METERS = 45;
/** A ditch is at least this deep below its lower lip, its lips this near. */
const DITCH_DEPTH_METERS = 2;
const LIP_REACH_METERS = 22;
/** The crest is the highest ground this far to either side of the spine: a ditch cuts through all of it. */
const CREST_REACH_METERS = 6;

const median = (values: number[]) => quantile(values, 0.5);
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : Number.NaN;
}
const round = (v: number, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits;

function measure(castle: Castle & { spine: Point[] }) {
  const doc = JSON.parse(fs.readFileSync(path.join(DIR, `${castle.id}.json`), "utf8")),
    lattice = doc.environment.relief.parts[0],
    n: number = lattice.columns,
    z: number[] = lattice.elevationsMeters,
    step: number = lattice.spacingMeters,
    half = -lattice.origin[0];
  const at = (c: number, r: number) => z[Math.max(0, Math.min(n - 1, r)) * n + Math.max(0, Math.min(n - 1, c))];
  const height = ([x, y]: Point) => {
    const fx = (x + half) / step,
      fy = (y + half) / step,
      c = Math.floor(fx),
      r = Math.floor(fy),
      t = fx - c,
      u = fy - r;
    return (at(c, r) * (1 - t) + at(c + 1, r) * t) * (1 - u) + (at(c, r + 1) * (1 - t) + at(c + 1, r + 1) * t) * u;
  };
  // The spine every metre.
  const spine: { p: Point; u: Point; s: number }[] = [];
  let walked = 0;
  for (let i = 1; i < castle.spine.length; i++) {
    const a = castle.spine[i - 1],
      b = castle.spine[i],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    for (let d = 0; d < l; d++) spine.push({ p: [a[0] + u[0] * d, a[1] + u[1] * d], u, s: walked + d });
    walked += l;
  }
  const nearest = (p: Point) =>
    spine.reduce(
      (best, s) => {
        const d = Math.hypot(p[0] - s.p[0], p[1] - s.p[1]);
        return d < best.d ? { d, s: s.s, u: s.u } : best;
      },
      { d: Infinity, s: 0, u: [1, 0] as Point }
    );

  const flat = new Uint8Array(n * n),
    core = new Uint8Array(n * n),
    seen = new Uint8Array(n * n);
  for (let r = 1; r < n - 1; r++)
    for (let c = 1; c < n - 1; c++)
      if (Math.hypot(at(c + 1, r) - at(c - 1, r), at(c, r + 1) - at(c, r - 1)) / (2 * step) < FLOOR_SLOPE)
        flat[r * n + c] = 1;
  for (let i = n; i < n * (n - 1); i++)
    if (flat[i] && flat[i + 1] && flat[i - 1] && flat[i + n] && flat[i - n]) core[i] = 1;
  const wards = [];
  for (let i = 0; i < n * n; i++) {
    if (!core[i] || seen[i]) continue;
    const queue = [i];
    seen[i] = 1;
    for (let h = 0; h < queue.length; h++)
      for (const d of [1, -1, n, -n])
        if (core[queue[h] + d] && !seen[queue[h] + d]) {
          seen[queue[h] + d] = 1;
          queue.push(queue[h] + d);
        }
    const cells = new Set(queue);
    for (const j of queue) for (const d of [1, -1, n, -n]) if (flat[j + d]) cells.add(j + d);
    const areaM2 = cells.size * step * step;
    if (areaM2 < WARD_AREA_M2[0] || areaM2 > WARD_AREA_M2[1]) continue;
    const points = [...cells].map((j): Point => [(j % n) * step - half, Math.floor(j / n) * step - half]),
      middle: Point = [
        points.reduce((v, p) => v + p[0], 0) / points.length,
        points.reduce((v, p) => v + p[1], 0) / points.length
      ],
      on = nearest(middle);
    if (on.d > SPINE_REACH_METERS) continue;
    const level = median([...cells].map(j => z[j])),
      extent = (v: Point) => {
        const t = points.map(p => p[0] * v[0] + p[1] * v[1]);
        return quantile(t, 0.97) - quantile(t, 0.03) + step;
      };
    // The scarp round it: how far the ground falls before it eases, and its steepest stretch.
    const falls: number[] = [],
      steepest: number[] = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2,
        v: Point = [Math.cos(a), Math.sin(a)];
      let edge = 0;
      for (let d = 0; d < 200; d += step) {
        const c = Math.round((middle[0] + v[0] * d + half) / step),
          r = Math.round((middle[1] + v[1] * d + half) / step);
        if (cells.has(r * n + c)) edge = d;
      }
      const out = (d: number) => height([middle[0] + v[0] * (edge + d), middle[1] + v[1] * (edge + d)]);
      let d = 2,
        steep = 0;
      while (d < 60 && (out(d) - out(d + 3)) / 3 > 0.45) {
        steep = Math.max(steep, (out(d) - out(d + 3)) / 3);
        d += 1;
      }
      const fall = level - out(d);
      if (fall > 1) {
        falls.push(fall);
        steepest.push((Math.atan(steep) * 180) / Math.PI);
      }
    }
    wards.push({
      station: round(on.s, 0),
      fromSpineMeters: round(on.d, 0),
      middle: middle.map(v => round(v, 0)),
      levelMeters: round(level),
      areaM2,
      alongMeters: round(extent(on.u), 0),
      acrossMeters: round(extent([-on.u[1], on.u[0]]), 0),
      fallingShare: round(falls.length / 24, 2),
      scarpMeters: round(median(falls)),
      scarpDegrees: round(median(steepest), 0)
    });
  }
  wards.sort((a, b) => a.station - b.station);

  const crest = spine.map(s => {
    let top = -Infinity;
    for (let d = -CREST_REACH_METERS; d <= CREST_REACH_METERS; d++)
      top = Math.max(top, height([s.p[0] - s.u[1] * d, s.p[1] + s.u[0] * d]));
    return top;
  });
  const ditches = [];
  for (let i = 1; i < crest.length - 1; i++) {
    const from = Math.max(0, i - LIP_REACH_METERS),
      to = Math.min(crest.length, i + LIP_REACH_METERS + 1);
    if (crest.slice(from, to).some((v, k) => v < crest[i] || (v === crest[i] && from + k < i))) continue;
    const left = Math.max(...crest.slice(from, i)),
      right = Math.max(...crest.slice(i + 1, to)),
      depth = Math.min(left, right) - crest[i];
    if (depth < DITCH_DEPTH_METERS) continue;
    let a = i,
      b = i;
    const lip = crest[i] + depth * 0.9;
    while (a > 0 && crest[a] < lip) a--;
    while (b < crest.length - 1 && crest[b] < lip) b++;
    ditches.push({ station: i, depthMeters: round(depth), widthMeters: b - a, floorMeters: round(crest[i]) });
  }
  const levels = wards.map(w => w.levelMeters),
    frameLow = quantile(z, 0.02);
  return {
    castle: castle.id,
    spineMeters: Math.round(walked),
    reliefMeters: round(Math.max(...levels) - frameLow, 0),
    climbMeters: round(Math.max(...levels) - Math.min(...levels), 0),
    wards,
    ditches
  };
}

const index = JSON.parse(fs.readFileSync(path.join(DIR, "index.json"), "utf8")) as { castles: Castle[] },
  rows = index.castles.filter((c): c is Castle & { spine: Point[] } => !!c.spine).map(measure),
  outArg = process.argv.indexOf("--out");
for (const row of rows) {
  const onSpine = row.wards.filter(w => w.fromSpineMeters <= 20),
    largest = Math.max(...row.wards.map(w => w.areaM2)),
    steps = onSpine.slice(1).map((w, i) => Math.abs(w.levelMeters - onSpine[i].levelMeters));
  console.log(
    [
      row.castle,
      `spine ${row.spineMeters} m`,
      `height ${row.reliefMeters} m`,
      `climb ${row.climbMeters} m`,
      `wards ${row.wards.length} (on the spine ${onSpine.length})`,
      `area median ${median(row.wards.map(w => w.areaM2))} largest ${largest}`,
      `total ${row.wards.reduce((v, w) => v + w.areaM2, 0)}`,
      `across ${median(onSpine.map(w => w.acrossMeters))}`,
      `step ${round(median(steps))} (max ${round(Math.max(...steps))})`,
      `scarp ${round(median(row.wards.map(w => w.scarpMeters)))} m ${median(row.wards.map(w => w.scarpDegrees))}°`,
      `ditches ${row.ditches.map(d => `${d.widthMeters}×${d.depthMeters}`).join(", ") || "none"}`
    ].join(" | ")
  );
}
if (outArg >= 0) {
  const file = process.argv[outArg + 1];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ design: "docs/plan/ce-meshless-japanese-hill-castles.md", rows }, null, 1)}\n`);
}
