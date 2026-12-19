/**
 * A fixed view of meshless documents' 3D ground, for comparing forts side by side (castle scarp K5,
 * docs/plan/ce-meshless-fort-castle-scarp.md §20): the render data's terrain mesh with its vertex colours, lit from the
 * north-west and seen from the south at a set elevation angle, with the castle's curtain in red and the 2D cliff
 * hachures in blue (straight down only). The 3D view's camera is not used, so two documents framed alike compare.
 *
 *   CE_SNAPSHOT_IN=a.json,b.json CE_SNAPSHOT_OUT=temp/snapshots [CE_SNAPSHOT_ELEVATION=90] [CE_SNAPSHOT_PAD=70] \
 *     [CE_SNAPSHOT_SCALE=3] npx vitest run src/city-editor/renderers/vector/terrainSnapshot.cli.test.ts
 *
 * An elevation of 90 looks straight down; lower angles look north from the south. The frame is the castle's curtain
 * grown by the pad (the whole document when it has no curtain). Each image is `<input name>-<elevation>.png`.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { it } from "vitest";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorRenderData } from "./renderData";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs");

const INPUTS = process.env.CE_SNAPSHOT_IN?.split(",").filter(Boolean) ?? [],
  OUT = process.env.CE_SNAPSHOT_OUT;

it.skipIf(!INPUTS.length || !OUT)(
  "draws a fixed view of each document's 3D ground",
  () => {
    const degrees = Number(process.env.CE_SNAPSHOT_ELEVATION ?? 90),
      elevation = (degrees * Math.PI) / 180,
      pad = Number(process.env.CE_SNAPSHOT_PAD ?? 70),
      scale = Number(process.env.CE_SNAPSHOT_SCALE ?? 3);
    fs.mkdirSync(OUT!, { recursive: true });
    for (const input of INPUTS) {
      const output = join(OUT!, `${basename(input, ".json")}-${degrees}.png`);
      const doc = JSON.parse(fs.readFileSync(input, "utf8")) as VectorCityDocument;
      const data = vectorRenderData(doc),
        terrain = data.terrain;
      if (!terrain) throw new Error(`${input}: no 3D ground`);
      const curtainPath = doc.paths["feature:castle:curtain"],
        curtain: Point[] = curtainPath ? samplePath(curtainPath).map(s => s.point) : [];
      const frame: Point[] = curtain.length
        ? curtain
        : [
            [-data.extentMeters / 2, -data.extentMeters / 2],
            [data.extentMeters / 2, data.extentMeters / 2]
          ];
      const x0 = Math.min(...frame.map(p => p[0])) - pad,
        x1 = Math.max(...frame.map(p => p[0])) + pad,
        y0 = Math.min(...frame.map(p => p[1])) - pad,
        y1 = Math.max(...frame.map(p => p[1])) + pad;

      const sin = Math.sin(elevation),
        cos = Math.cos(elevation);
      // Screen: x east; up = height·cos + north·sin; depth (larger is farther) = north·cos − height·sin.
      const P = terrain.points;
      let hMin = Infinity,
        hMax = -Infinity;
      for (const p of P)
        if (p[0] >= x0 && p[0] <= x1 && p[2] >= y0 && p[2] <= y1) {
          hMin = Math.min(hMin, p[1]);
          hMax = Math.max(hMax, p[1]);
        }
      const upOf = (h: number, y: number) => h * cos + y * sin,
        upMin = Math.min(upOf(hMin, y0), upOf(hMax, y0), upOf(hMin, y1), upOf(hMax, y1)),
        upMax = Math.max(upOf(hMin, y0), upOf(hMax, y0), upOf(hMin, y1), upOf(hMax, y1));
      const W = Math.round((x1 - x0) * scale),
        H = Math.round((upMax - upMin) * scale) || 1;
      const png = new PNG({ width: W, height: H });
      png.data.fill(255);
      const depth = new Float32Array(W * H).fill(Infinity);
      const sx = (x: number) => (x - x0) * scale,
        sy = (h: number, y: number) => (upMax - upOf(h, y)) * scale,
        dz = (h: number, y: number) => y * cos - h * sin;
      const light = [-0.45, 0.8, 0.4],
        ll = Math.hypot(...light);
      const C = terrain.colors ?? [],
        I = terrain.indices;
      for (let k = 0; k < I.length; k += 3) {
        const a = P[I[k]],
          b = P[I[k + 1]],
          c = P[I[k + 2]];
        if (
          Math.max(a[0], b[0], c[0]) < x0 ||
          Math.min(a[0], b[0], c[0]) > x1 ||
          Math.max(a[2], b[2], c[2]) < y0 ||
          Math.min(a[2], b[2], c[2]) > y1
        )
          continue;
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
          v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const nl = Math.hypot(...n) || 1;
        n = n.map(x => x / nl);
        if (n[1] < 0) n = n.map(x => -x);
        const shade = 0.5 + 0.5 * Math.max(0, (n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) / ll);
        const colour = [0, 1, 2].map(j => {
          const mean = C.length ? (C[I[k] * 3 + j] + C[I[k + 1] * 3 + j] + C[I[k + 2] * 3 + j]) / 3 : 0.85;
          return Math.min(255, mean * shade * 255);
        });
        const ax = sx(a[0]),
          ay = sy(a[1], a[2]),
          bx = sx(b[0]),
          by = sy(b[1], b[2]),
          cx = sx(c[0]),
          cy = sy(c[1], c[2]);
        const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (Math.abs(area) < 1e-9) continue;
        const za = dz(a[1], a[2]),
          zb = dz(b[1], b[2]),
          zc = dz(c[1], c[2]);
        for (
          let yy = Math.max(0, Math.floor(Math.min(ay, by, cy)));
          yy <= Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
          yy++
        )
          for (
            let xx = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
            xx <= Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
            xx++
          ) {
            const px = xx + 0.5,
              py = yy + 0.5,
              w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area,
              w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area,
              w2 = 1 - w0 - w1;
            if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
            const z = w0 * za + w1 * zb + w2 * zc,
              o = yy * W + xx;
            if (z >= depth[o]) continue;
            depth[o] = z;
            png.data[o * 4] = colour[0];
            png.data[o * 4 + 1] = colour[1];
            png.data[o * 4 + 2] = colour[2];
            png.data[o * 4 + 3] = 255;
          }
      }

      /** A line on the ground (its height read from the nearest drawn pixel's depth is not needed from above). */
      const groundLine = (p: Point, q: Point, rgb: number[], height?: (p: Point) => number) => {
        const steps = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * scale * 2);
        for (let i = 0; i <= steps; i++) {
          const t = i / steps,
            x = p[0] + (q[0] - p[0]) * t,
            y = p[1] + (q[1] - p[1]) * t,
            h = height ? height([x, y]) : 0,
            X = Math.round(sx(x)),
            Y = Math.round(sy(h, y));
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const o = (Y * W + X) * 4;
          png.data[o] = rgb[0];
          png.data[o + 1] = rgb[1];
          png.data[o + 2] = rgb[2];
        }
      };
      if (elevation > Math.PI / 2 - 1e-6) {
        for (let i = 0; i < curtain.length - 1; i++) groundLine(curtain[i], curtain[i + 1], [200, 30, 30]);
        for (const [p, q] of data.cliffHachures ?? []) groundLine(p, q, [30, 30, 160]);
      }
      fs.writeFileSync(output, PNG.sync.write(png));
    }
  },
  600_000
);
