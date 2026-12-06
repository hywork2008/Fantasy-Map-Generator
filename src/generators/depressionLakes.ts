import { min } from "d3";
import { worldContext } from "@/context/worldContext";
import { generationRequestStore } from "@/state/generationRequestStore";
import { TIME } from "@/utils/debug";

/**
 * The elevation limit at which `addLakesInDeepDepressions()` does nothing.
 *
 * The generation used to read the limit from a `#lakeElevationLimitOutput` element that the
 * React UI no longer renders, so it always fell back to this value and no depression lake was
 * added. Callers pass it explicitly to keep generated maps unchanged; wiring the
 * `lakeElevationLimit` option in here would change them.
 */
export const DEPRESSION_LAKES_OFF_LIMIT = 80;

/** Turns closed grid depressions deeper than `elevationLimit` into lakes. */
export function addLakesInDeepDepressions(elevationLimit: number) {
  TIME && console.time("addLakesInDeepDepressions");
  if (elevationLimit === DEPRESSION_LAKES_OFF_LIMIT) return;

  const { cells: gridCells, features } = worldContext.grid;
  const { c, h, b } = gridCells;

  for (const i of gridCells.i) {
    if (b[i] || h[i] < 20) continue;

    const minHeight = min(c[i].map((idx: number) => h[idx])) ?? Infinity;
    if (h[i] > minHeight) continue;

    let deep = true;
    const threshold = h[i] + elevationLimit;
    const queue = [i];
    const checked: boolean[] = [];
    checked[i] = true;

    while (deep && queue.length) {
      const q = queue.pop()!;

      for (const n of c[q]) {
        if (checked[n]) continue;
        if (h[n] >= threshold) continue;
        if (h[n] < 20) {
          deep = false;
          break;
        }

        checked[n] = true;
        queue.push(n);
      }
    }

    if (deep) {
      const lakeCells = [i].concat(c[i].filter((n: number) => h[n] === h[i]));
      addLake(lakeCells);
    }
  }

  function addLake(lakeCells: number[]) {
    const f = features.length;

    lakeCells.forEach(i => {
      gridCells.h[i] = 19;
      gridCells.t[i] = -1;
      gridCells.f[i] = f;
      c[i].forEach((n: number) => {
        if (!lakeCells.includes(n)) gridCells.t[n] = 1;
      });
    });

    features.push({ i: f, land: false, border: false, type: "lake" });
  }

  TIME && console.timeEnd("addLakesInDeepDepressions");
}

/** Opens grid lakes separated from the ocean by a single low cell. */
export function openNearSeaLakes() {
  if (generationRequestStore.getState().template === "Atoll") return;

  const { cells: gridCells, features } = worldContext.grid;
  if (!features.find(f => f.type === "lake")) return;
  TIME && console.time("openLakes");
  const LIMIT = 22;

  for (const i of gridCells.i) {
    const lakeFeatureId = gridCells.f[i];
    if (features[lakeFeatureId].type !== "lake") continue;

    check_neighbours: for (const c of gridCells.c[i]) {
      if (gridCells.t[c] !== 1 || gridCells.h[c] > LIMIT) continue;

      for (const n of gridCells.c[c]) {
        const ocean = gridCells.f[n];
        if (features[ocean].type !== "ocean") continue;
        removeLake(c, lakeFeatureId, ocean);
        break check_neighbours;
      }
    }
  }

  function removeLake(thresholdCellId: number, lakeFeatureId: number, oceanFeatureId: number) {
    gridCells.h[thresholdCellId] = 19;
    gridCells.t[thresholdCellId] = -1;
    gridCells.f[thresholdCellId] = oceanFeatureId;
    gridCells.c[thresholdCellId].forEach((c: number) => {
      if (gridCells.h[c] >= 20) gridCells.t[c] = 1;
    });

    gridCells.i.forEach((i: number) => {
      if (gridCells.f[i] === lakeFeatureId) gridCells.f[i] = oceanFeatureId;
    });
    features[lakeFeatureId].type = "ocean";
  }

  TIME && console.timeEnd("openLakes");
}
