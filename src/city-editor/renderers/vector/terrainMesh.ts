import { pointInPolygon } from "@/city-editor/generators/geom";
import { type ContourLine, fieldContours } from "@/city-editor/generators/terrainField/contours";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import { scarpFaceAt, type VectorScarp } from "@/city-editor/generators/vector/terrain/scarp";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { naturalCliffHachures, scarpHachures, strongholdCliffHachures } from "./cliffHachures";
import type { DrawnTerrain, FinishedGround } from "./finishedGround";
import type { VectorRenderData } from "./renderDataTypes";
import { riverBankPoints } from "./riverBanks";

/** A lattice cell the natural ground falls across steeper than this (rise over run) is a cliff's, refined (§11.1). */
const CLIFF_CELL_GRADE = 1.5;

const NATURAL_CLIFF_CELL_GRADE = 1.0;

const MAX_NATURAL_CLIFF_CELLS = 4000;

function niceTerrainContourInterval(spanMeters: number): number {
  if (spanMeters <= 28) return 2;
  if (spanMeters <= 90) return 5;
  if (spanMeters <= 240) return 10;
  return 20;
}

/** An earth scarp face's colour in 3D: bare cut earth, darker than the ground it was cut from (§8.1). */
const SCARP_EARTH_COLOR = [0.72, 0.62, 0.47];

/** A hill castle's trodden floors, and its scarps and ditches: cut soil that weathers darker. */
const HILL_COLORS = { floor: [0.77, 0.7, 0.56], scarp: [0.63, 0.55, 0.41] };

/** The ground of a town on relief as a mesh, with its contour lines and the hachures of its cliffs; empty on level ground. */
export function vectorTerrainMesh({
  doc,
  terrain,
  finished: { cuts, groundAtFromNatural },
  center,
  extent
}: {
  doc: VectorCityDocument;
  terrain: DrawnTerrain;
  finished: FinishedGround;
  center: Point;
  extent: number;
}) {
  let terrainMesh: VectorRenderData["terrain"],
    contours: ContourLine[] | undefined,
    contourIntervalMeters: number | undefined,
    cliffHachures: [Point, Point][] | undefined;
  if (terrain.hasRelief) {
    // Fine enough for a motte or a castle hill: about 4 m in a town frame, no more than 385² vertices, with cells
    // straddling building/yard/castle/street cuts refined to ~1 m so coarse triangles never drape over levelled ground
    // (docs/plan/ce-meshless-natural-relief.md §7.1).
    const count = Math.max(64, Math.min(384, Math.ceil(extent / 4))),
      grid = count + 1,
      step = extent / count,
      originX = center[0] - extent / 2,
      originY = center[1] - extent / 2,
      points: [number, number, number][] = [],
      indices: number[] = [],
      colors: number[] = [],
      naturalY = new Float32Array(grid * grid),
      finishedY = new Float32Array(grid * grid),
      cutDepth = new Float32Array(grid * grid);
    for (let y = 0; y <= count; y++)
      for (let x = 0; x <= count; x++) {
        const p: Point = [originX + x * step, originY + y * step],
          nat = terrain.heightAt(p),
          fin = groundAtFromNatural(p, nat),
          idx = y * grid + x;
        naturalY[idx] = nat;
        finishedY[idx] = fin;
        cutDepth[idx] = Math.max(0, nat - fin);
        points.push([p[0], fin - 0.01, p[1]]);
      }
    const natAt = (x: number, y: number) =>
      naturalY[Math.min(count, Math.max(0, y)) * grid + Math.min(count, Math.max(0, x))];
    // Earth on gentle ground, grey rock on natural slopes steeper than 1:1 (§7.1). Using the natural slope avoids
    // painting vertical cut edges around buildings and yards as bare rock.
    const earthOrRock = (slope: number) => {
      const rock = Math.min(1, Math.max(0, (slope - 0.7) / 0.5));
      return [0.925 + (0.55 - 0.925) * rock, 0.902 + (0.54 - 0.902) * rock, 0.851 + (0.52 - 0.851) * rock];
    };
    // A castle scarp's face shows what it is cut in (castle scarp §8.1, K4): bare earth on a hill, rock above.
    const scarps = (doc.environment?.relief?.earthworks ?? []).filter((w): w is VectorScarp => w.kind === "scarp"),
      scarpFace = (p: Point, ground: number) => {
        for (const e of scarps) {
          const face = scarpFaceAt(e, p, ground);
          if (face) return face;
        }
        return undefined;
      },
      // A hill castle's scarps and ditches, which are cut in the mountain's soil and not its rock.
      hillWorks: { line: Point[]; reach: number; floor?: Point[] }[] =
        doc.generation?.settings.castle?.footing === "ridge"
          ? (doc.environment?.relief?.earthworks ?? []).flatMap(w =>
              w.ownerId !== CASTLE_FEATURE_ID
                ? []
                : w.kind === "platform"
                  ? [{ line: [...w.outline, w.outline[0]], reach: w.runMeters, floor: w.outline }]
                  : w.kind === "ditch"
                    ? [{ line: w.line, reach: w.widthMeters / 2 }]
                    : []
            )
          : [],
      // Its floors over the scarps that fall to them.
      hillCut = (p: Point): keyof typeof HILL_COLORS | undefined =>
        hillWorks.some(w => w.floor && pointInPolygon(p, w.floor))
          ? "floor"
          : hillWorks.some(({ line, reach }) =>
                line.some((b, i) => i > 0 && pointSegmentDistance(p, line[i - 1], b) < reach + 1)
              )
            ? "scarp"
            : undefined,
      groundColor = (p: Point, ground: number, slope: number) => {
        const cut = hillWorks.length ? hillCut(p) : undefined;
        if (cut) return HILL_COLORS[cut];
        const face = scarps.length ? scarpFace(p, ground) : undefined;
        if (face === "earth") return SCARP_EARTH_COLOR;
        return earthOrRock(face ? Math.max(slope, 1.2) : slope);
      };
    for (let y = 0; y <= count; y++)
      for (let x = 0; x <= count; x++)
        colors.push(
          ...groundColor(
            [originX + x * step, originY + y * step],
            naturalY[y * grid + x],
            Math.hypot(natAt(x + 1, y) - natAt(x - 1, y), natAt(x, y + 1) - natAt(x, y - 1)) / (2 * step)
          )
        );
    // A stronghold's cliffs (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §11.1), generalized to natural
    // heightmap cliffs without a `rock-mass` (bounded by MAX_NATURAL_CLIFF_CELLS): steep cells are refined to ~1 m
    // so cliff brows and scarp faces stay sharp and coloured with rock gradient slopes.
    const hasRockMass = (doc.environment?.relief?.parts ?? []).some(part => part.kind === "rock-mass");
    let cliffs: Uint8Array | undefined;
    if (terrain.relief && hasRockMass) {
      cliffs = new Uint8Array(count * count);
      for (let y = 0; y < count; y++)
        for (let x = 0; x < count; x++) {
          const i00 = y * grid + x,
            n00 = naturalY[i00],
            n10 = naturalY[i00 + 1],
            n01 = naturalY[i00 + grid],
            n11 = naturalY[i00 + grid + 1];
          if (Math.max(n00, n10, n01, n11) - Math.min(n00, n10, n01, n11) > step * CLIFF_CELL_GRADE)
            cliffs[y * count + x] = 1;
        }
    } else if (terrain.relief) {
      const candidates: { idx: number; drop: number }[] = [];
      for (let y = 0; y < count; y++)
        for (let x = 0; x < count; x++) {
          const i00 = y * grid + x,
            n00 = naturalY[i00],
            n10 = naturalY[i00 + 1],
            n01 = naturalY[i00 + grid],
            n11 = naturalY[i00 + grid + 1],
            drop = Math.max(n00, n10, n01, n11) - Math.min(n00, n10, n01, n11);
          if (drop > step * NATURAL_CLIFF_CELL_GRADE) candidates.push({ idx: y * count + x, drop });
        }
      if (candidates.length) {
        cliffs = new Uint8Array(count * count);
        if (candidates.length > MAX_NATURAL_CLIFF_CELLS) candidates.sort((a, b) => b.drop - a.drop);
        const keep = Math.min(candidates.length, MAX_NATURAL_CLIFF_CELLS);
        for (let i = 0; i < keep; i++) cliffs[candidates[i].idx] = 1;
      }
    }
    const sub = terrain.relief ? Math.max(2, Math.min(4, Math.ceil(step / 1))) : 1,
      refined = new Uint8Array(count * count);
    if (sub > 1) {
      const mark = new Uint8Array(count * count);
      for (let y = 0; y < count; y++)
        for (let x = 0; x < count; x++) {
          const i00 = y * grid + x,
            c00 = cutDepth[i00],
            c10 = cutDepth[i00 + 1],
            c01 = cutDepth[i00 + grid],
            c11 = cutDepth[i00 + grid + 1];
          if (Math.max(c00, c10, c01, c11) - Math.min(c00, c10, c01, c11) > 0.15) mark[y * count + x] = 1;
        }
      if (cliffs) for (let i = 0; i < mark.length; i++) if (cliffs[i]) mark[i] = 1;
      // A river's bank falls to the bed within a cell: drawn coarsely, its waterline would be a row of teeth.
      for (const p of riverBankPoints(terrain, step / 2)) {
        const x = Math.floor((p[0] - originX) / step),
          y = Math.floor((p[1] - originY) / step);
        if (x >= 0 && x < count && y >= 0 && y < count) mark[y * count + x] = 1;
      }
      // A scarp's face is drawn finely however gentle (an earth face is 40°, under the cliff grade), so its brow and
      // foot stay sharp lines and the berm does not sag into it (castle scarp §8.1).
      if (scarps.length)
        for (let y = 0; y < count; y++)
          for (let x = 0; x < count; x++) {
            if (mark[y * count + x]) continue;
            // The face runs 5 to 6 m out (§7.2), wider than a cell, so one of a face cell's corners lies on it.
            const i00 = y * grid + x;
            if (
              scarpFace([originX + x * step, originY + y * step], naturalY[i00]) ||
              scarpFace([originX + (x + 1) * step, originY + y * step], naturalY[i00 + 1]) ||
              scarpFace([originX + x * step, originY + (y + 1) * step], naturalY[i00 + grid]) ||
              scarpFace([originX + (x + 1) * step, originY + (y + 1) * step], naturalY[i00 + grid + 1])
            )
              mark[y * count + x] = 1;
          }
      // The cut at a wall's foot on natural ground is narrower than a cell: the cells along the wall are drawn finely.
      for (const e of scarps) {
        const reach = Math.max(...e.toeMeters);
        if (reach > 3 * step) continue;
        const cells = Math.ceil(reach / step);
        for (const p of e.ring) {
          const cx = Math.floor((p[0] - originX) / step),
            cy = Math.floor((p[1] - originY) / step);
          for (let y = Math.max(0, cy - cells); y <= Math.min(count - 1, cy + cells); y++)
            for (let x = Math.max(0, cx - cells); x <= Math.min(count - 1, cx + cells); x++) mark[y * count + x] = 1;
        }
      }
      // A hill castle's floors end in scarps, and its ditches are cut, within a cell or two.
      for (const { line, reach } of hillWorks) {
        const cells = Math.ceil(reach / step);
        for (let i = 1; i < line.length; i++) {
          const [a, b] = [line[i - 1], line[i]],
            n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
          for (let k = 0; k <= n; k++) {
            const cx = Math.floor((a[0] + ((b[0] - a[0]) * k) / n - originX) / step),
              cy = Math.floor((a[1] + ((b[1] - a[1]) * k) / n - originY) / step);
            for (let y = Math.max(0, cy - cells); y <= Math.min(count - 1, cy + cells); y++)
              for (let x = Math.max(0, cx - cells); x <= Math.min(count - 1, cx + cells); x++) mark[y * count + x] = 1;
          }
        }
      }
      for (let y = 0; y < count; y++)
        for (let x = 0; x < count; x++) {
          if (!mark[y * count + x]) continue;
          refined[y * count + x] = 1;
          if (x > 0) refined[y * count + x - 1] = 1;
          if (x + 1 < count) refined[y * count + x + 1] = 1;
          if (y > 0) refined[(y - 1) * count + x] = 1;
          if (y + 1 < count) refined[(y + 1) * count + x] = 1;
        }
      // Also refine every cell overlapping a building/yard/castle cut so narrow footprints between grid points cut cleanly.
      for (const cut of cuts) {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        for (const [qx, qy] of cut.ring) {
          if (qx < minX) minX = qx;
          if (qx > maxX) maxX = qx;
          if (qy < minY) minY = qy;
          if (qy > maxY) maxY = qy;
        }
        const x0 = Math.max(0, Math.floor((minX - originX) / step) - 1),
          x1 = Math.min(count - 1, Math.floor((maxX - originX) / step) + 1),
          y0 = Math.max(0, Math.floor((minY - originY) / step) - 1),
          y1 = Math.min(count - 1, Math.floor((maxY - originY) / step) + 1);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) refined[y * count + x] = 1;
      }
    }
    const pushQuad = (i00: number, i10: number, i01: number, i11: number) => {
      // Pick the lower diagonal so a high corner outside a cut drapes as little as possible into the lowered side.
      if (points[i00][1] + points[i11][1] < points[i10][1] + points[i01][1]) indices.push(i00, i10, i11, i00, i11, i01);
      else indices.push(i00, i10, i01, i10, i11, i01);
    };
    const isRefined = (x: number, y: number) =>
      x >= 0 && x < count && y >= 0 && y < count && refined[y * count + x] === 1;
    // The natural heights of a refined cell's sub-grid with a one-point margin, so every sub-vertex is coloured by its
    // own fine slope from the same samples its neighbour cell takes (no 4 m colour seams; docs/plan/
    // ce-meshless-real-castle-references.md §11, the 3D ground's steps).
    const natStride = sub + 3;
    const natBuf = new Float64Array(natStride * natStride);
    // Fine natural heights by fine-grid index: neighbouring refined cells share their edges and margins.
    const fineSpan = count * sub + 3,
      fineNatural = new Map<number, number>();
    // Sub-vertices shared by two refined cells, by position: a refined cell reuses the vertex its neighbour made on
    // their common edge (and the coarse grid's corners), so `computeVertexNormals` averages across the edge instead of
    // leaving a shading seam round every refined cell.
    const shared = new Map<number, number>();
    const subKey = (gx: number, gy: number) => gy * (count * sub + 1) + gx;
    for (let y = 0; y < count; y++)
      for (let x = 0; x < count; x++) {
        const i00 = y * grid + x,
          i10 = i00 + 1,
          i01 = i00 + grid,
          i11 = i01 + 1;
        if (!refined[y * count + x]) {
          // On ground no cut touches, the diagonal nearer the true height at the cell's centre: the "lower" rule
          // flips from cell to cell on a natural slope and saws it into steps.
          if (cutDepth[i00] + cutDepth[i10] + cutDepth[i01] + cutDepth[i11] === 0) {
            // The centre by Catmull-Rom over the 4 × 4 coarse heights round the cell, like the lattice itself.
            const cr = (a: number, b: number, c: number, d: number) => (9 * (b + c) - a - d) / 16;
            const row = (ry: number) => cr(natAt(x - 1, ry), natAt(x, ry), natAt(x + 1, ry), natAt(x + 2, ry));
            const mid = cr(row(y - 1), row(y), row(y + 1), row(y + 2)) - 0.01;
            if (
              Math.abs((points[i00][1] + points[i11][1]) / 2 - mid) <=
              Math.abs((points[i10][1] + points[i01][1]) / 2 - mid)
            )
              indices.push(i00, i10, i11, i00, i11, i01);
            else indices.push(i00, i10, i01, i10, i11, i01);
          } else pushQuad(i00, i10, i01, i11);
          continue;
        }
        for (let iy = 0; iy < natStride; iy++) {
          const fy = y * sub + iy,
            rowOff = iy * natStride;
          for (let ix = 0; ix < natStride; ix++) {
            const fx = x * sub + ix,
              key = fy * fineSpan + fx;
            let nat = fineNatural.get(key);
            if (nat === undefined) {
              nat = terrain.heightAt([originX + ((fx - 1) / sub) * step, originY + ((fy - 1) / sub) * step]);
              fineNatural.set(key, nat);
            }
            natBuf[rowOff + ix] = nat;
          }
        }
        const snapLeft = !isRefined(x - 1, y),
          snapRight = !isRefined(x + 1, y),
          snapTop = !isRefined(x, y - 1),
          snapBottom = !isRefined(x, y + 1),
          y00 = points[i00][1],
          y10 = points[i10][1],
          y01 = points[i01][1],
          y11 = points[i11][1],
          cellIdx: number[] = [];
        for (let sy = 0; sy <= sub; sy++) {
          const ty = sy / sub,
            py = originY + (y + ty) * step;
          for (let sx = 0; sx <= sub; sx++) {
            const tx = sx / sub,
              px = originX + (x + tx) * step;
            const ci = (sy + 1) * natStride + (sx + 1);
            const corner =
              sx === 0 && sy === 0
                ? i00
                : sx === sub && sy === 0
                  ? i10
                  : sx === 0 && sy === sub
                    ? i01
                    : sx === sub && sy === sub
                      ? i11
                      : -1;
            if (corner >= 0) {
              cellIdx.push(corner);
              continue;
            }
            const snapped =
              (sx === 0 && snapLeft) ||
              (sx === sub && snapRight) ||
              (sy === 0 && snapTop) ||
              (sy === sub && snapBottom);
            const onEdge = sx === 0 || sy === 0 || sx === sub || sy === sub,
              key = subKey(x * sub + sx, y * sub + sy);
            if (onEdge && !snapped) {
              const known = shared.get(key);
              if (known !== undefined) {
                cellIdx.push(known);
                continue;
              }
              shared.set(key, points.length);
            }
            cellIdx.push(points.length);
            let h: number;
            if (sx === 0 && snapLeft) h = y00 + (y01 - y00) * ty;
            else if (sx === sub && snapRight) h = y10 + (y11 - y10) * ty;
            else if (sy === 0 && snapTop) h = y00 + (y10 - y00) * tx;
            else if (sy === sub && snapBottom) h = y01 + (y11 - y01) * tx;
            else h = groundAtFromNatural([px, py], natBuf[ci]) - 0.01;
            points.push([px, h, py]);
            // Every refined cell, a cliff or its neighbour, is coloured by its fine natural slope (§7.1).
            const finePitch = step / sub;
            colors.push(
              ...groundColor(
                [px, py],
                natBuf[ci],
                Math.hypot(natBuf[ci + 1] - natBuf[ci - 1], natBuf[ci + natStride] - natBuf[ci - natStride]) /
                  (2 * finePitch)
              )
            );
          }
        }
        for (let sy = 0; sy < sub; sy++)
          for (let sx = 0; sx < sub; sx++) {
            const s00 = sy * (sub + 1) + sx;
            pushQuad(cellIdx[s00], cellIdx[s00 + 1], cellIdx[s00 + sub + 1], cellIdx[s00 + sub + 2]);
          }
      }
    terrainMesh = { points, indices, colors };
    const elevations = finishedY;
    let low = Infinity,
      high = -Infinity;
    for (const value of elevations) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const isTerrainDoc = Boolean(doc.context.terrainSummary);
    const contourInterval = isTerrainDoc ? niceTerrainContourInterval(high - low) : Math.max(5, (high - low) / 50);
    if (isTerrainDoc) contourIntervalMeters = contourInterval;
    contours = fieldContours(
      {
        origin: [center[0] - extent / 2, center[1] - extent / 2],
        sampleMeters: extent / count,
        columns: count + 1,
        rows: count + 1,
        elevationsMeters: elevations
      },
      contourInterval
    );
    if (cliffs) {
      cliffHachures = hasRockMass
        ? [...strongholdCliffHachures(doc, terrain.heightAt), ...scarpHachures(scarps, terrain.heightAt)]
        : naturalCliffHachures(
            cliffs,
            count,
            originX,
            originY,
            step,
            naturalY,
            grid,
            terrain.heightAt,
            terrain.waterAt
          );
    }
    const stripCliffs = Boolean(cliffs && (hasRockMass || (cliffHachures?.length ?? 0) > 0));
    if (stripCliffs || isTerrainDoc) {
      const onCliff = (p: Point) => {
        if (!stripCliffs || !cliffs) return false;
        const x = Math.floor((p[0] - originX) / step),
          y = Math.floor((p[1] - originY) / step);
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const cx = x + dx,
              cy = y + dy;
            if (cx >= 0 && cy >= 0 && cx < count && cy < count && cliffs[cy * count + cx]) return true;
          }
        return false;
      };
      const omitPoint = (p: Point) => onCliff(p) || (isTerrainDoc && terrain.waterAt(p) !== null);
      contours = contours.flatMap(line => {
        const runs: ContourLine[] = [];
        let run: Point[] = [];
        for (const p of line.points) {
          if (omitPoint(p)) {
            if (run.length >= 2) runs.push({ elevation: line.elevation, points: run });
            run = [];
          } else run.push(p);
        }
        if (run.length >= 2) runs.push({ elevation: line.elevation, points: run });
        return runs;
      });
    }
  }
  return { terrainMesh, contours, contourIntervalMeters, cliffHachures };
}
