import type { WorldContext } from "@/context/worldContext";
import type { RiverLaneCentreline } from "@/services/harbourLanes";
import { harbourModelEnabled } from "@/services/harbourSiting";
import { riverCenterline, riverMouthAtCoast } from "@/services/riverCoastCut";
import { catmullRomRiverCubics } from "@/services/riverCurveGeometry";
import { objectId } from "@/utils/objectId";
import { Rivers } from "../river-generator";

/** The river curve (riverCoastCut RIVER_CURVE_ALPHA): river lanes on harbour-model maps follow it. */
const RIVER_LANE_CURVE_ALPHA = 0.1;

/** The drawn course of every river, as the routes read it. */
export class RiverCourses {
  /** Steps `from-to` between consecutive cells of a river, both ways. */
  readonly adjacency = new Set<string>();
  readonly polygons = new Map<number, [number, number, number][]>();
  readonly centrelines = new Map<number, RiverLaneCentreline>();
  private cellPolygonIndex = new Map<number, { riverId: number; polygonIdx: number }>();
  /** `syncKey()` of the rivers `sync()` last read; null before the first sync. */
  private syncedKey: string | null = null;

  constructor(private readonly owner: { readonly worldContext: WorldContext }) {}

  /**
   * A fingerprint of everything `sync()` reads: the pack, its rivers' cells, the flux and height of those cells,
   * the coastline features and the two river options. Cheap (one pass over the river cells) against the river
   * geometry it guards, which costs 100-160 ms a call on a world map (docs/plan/mineral-earth-composition.md §9).
   */
  private syncKey(): string {
    const { pack, options } = this.owner.worldContext;
    const { fl, h } = pack.cells;
    let hash = 2166136261;
    const mix = (value: number) => {
      hash = Math.imul(hash ^ (value | 0), 16777619);
      hash = Math.imul(hash ^ Math.round((value % 1) * 1e6), 16777619);
    };
    for (const river of pack.rivers ?? []) {
      if (!river) continue;
      mix(river.i);
      mix(river.cells.length);
      for (const cell of river.cells) {
        mix(cell);
        if (cell >= 0) {
          mix(fl?.[cell] ?? 0);
          mix(h?.[cell] ?? 0);
        }
      }
    }
    return [
      objectId(pack),
      objectId(pack.rivers),
      objectId(pack.features),
      options?.harbourModel === true ? 1 : 0,
      options?.riverMouthAtCoast === true ? 1 : 0,
      hash >>> 0
    ].join(":");
  }

  /** `sync()` unless the rivers it reads are the ones it last read: adding a road does not move a river. */
  syncIfChanged(): void {
    if (this.syncedKey !== null && this.syncedKey === this.syncKey()) return;
    this.sync();
  }

  sync(): void {
    const { pack } = this.owner.worldContext;
    this.syncedKey = null;
    this.adjacency.clear();
    this.polygons.clear();
    this.centrelines.clear();
    this.cellPolygonIndex.clear();

    for (const river of pack.rivers ?? []) {
      if (!river) continue;

      for (let seqIdx = 0; seqIdx < river.cells.length; seqIdx++) {
        const cell = river.cells[seqIdx];
        if (cell < 0) continue;
        if (seqIdx + 1 < river.cells.length) {
          const nextCell = river.cells[seqIdx + 1];
          this.adjacency.add(`${cell}-${nextCell}`);
          if (nextCell >= 0) this.adjacency.add(`${nextCell}-${cell}`);
        }
      }

      // On coast-cut maps the river, and so its lanes, end at the drawn coast (H2, H4): a lane
      // projected onto the reach past the coast would sail out to sea and fold back.
      const meandered = Rivers.addMeandering(river.cells);
      const centreline = riverMouthAtCoast(this.owner.worldContext)
        ? riverCenterline(this.owner.worldContext, river, meandered, undefined, 1, false)
        : null;
      const polygon = centreline?.points ?? meandered;
      this.polygons.set(river.i, polygon);
      // Harbour-model maps draw river lanes on the curve the physical water is built on (H4b).
      if (harbourModelEnabled(this.owner.worldContext))
        this.centrelines.set(river.i, {
          points: polygon,
          cubics: centreline
            ? centreline.cubics
            : catmullRomRiverCubics(
                meandered.map(p => [p[0], p[1]] as const),
                RIVER_LANE_CURVE_ALPHA
              )
        });

      let cursor = 0;
      for (const cell of river.cells) {
        if (cell < 0) continue;
        const [cx, cy] = pack.cells.p[cell];
        while (cursor < polygon.length && (polygon[cursor][0] !== cx || polygon[cursor][1] !== cy)) {
          cursor++;
        }
        if (cursor < polygon.length) {
          this.cellPolygonIndex.set(cell, { riverId: river.i, polygonIdx: cursor });
          cursor++;
        }
      }
    }
    this.syncedKey = this.syncKey();
  }

  addMeandering(cells: number[], anchors: [number, number][]): [number, number, number][] {
    const result: [number, number, number][] = [];
    let i = 0;

    while (i < cells.length) {
      const cell = cells[i];
      const polyInfo = this.cellPolygonIndex.get(cell);

      if (!polyInfo) {
        const [ax, ay] = anchors[i];
        result.push([ax, ay, cell]);
        i++;
        continue;
      }

      const riverId = polyInfo.riverId;
      let runEnd = i + 1;
      while (runEnd < cells.length) {
        const nextInfo = this.cellPolygonIndex.get(cells[runEnd]);
        if (!nextInfo || nextInfo.riverId !== riverId) break;
        runEnd++;
      }

      const polygon = this.polygons.get(riverId)!;
      const runCells = cells.slice(i, runEnd);
      const startPolyIdx = this.cellPolygonIndex.get(runCells[0])!.polygonIdx;
      const endPolyIdx = this.cellPolygonIndex.get(runCells[runCells.length - 1])!.polygonIdx;
      const isUpstream = startPolyIdx > endPolyIdx;

      const fromIdx = Math.min(startPolyIdx, endPolyIdx);
      const toIdx = Math.max(startPolyIdx, endPolyIdx);
      const rawSlice = polygon.slice(fromIdx, toIdx + 1);
      const orderedSlice = isUpstream ? rawSlice.slice().reverse() : rawSlice;

      const anchorSlicePos = new Map<number, number>();
      for (let ci = 0; ci < runCells.length; ci++) {
        const pIdx = this.cellPolygonIndex.get(runCells[ci])!.polygonIdx;
        const slicePos = isUpstream ? startPolyIdx - pIdx : pIdx - startPolyIdx;
        anchorSlicePos.set(slicePos, ci);
      }

      let cellRunIdx = 0;
      for (let k = 0; k < orderedSlice.length; k++) {
        const anchor = anchorSlicePos.get(k);
        if (anchor !== undefined) cellRunIdx = anchor;
        result.push([orderedSlice[k][0], orderedSlice[k][1], runCells[cellRunIdx]]);
      }

      i = runEnd;
    }

    return result;
  }
}
