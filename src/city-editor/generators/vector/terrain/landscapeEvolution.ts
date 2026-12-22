/**
 * Valleys and ridges worn out of a rough block of land (docs/plan/ce-meshless-natural-fort-terrain.md §4.3): streams
 * cut down in proportion to the land they drain (stream power, solved implicitly from the outlets up, after Braun and
 * Willett 2013), slopes too steep for their rock slump onto the cell they drain to, and soil creeps from the crests
 * into the hollows. A network of branching spurs comes out of it, which hills and ridges laid one by one do not give.
 */
import { type HeightmapGrid, valueNoise2d } from "./heightmapEngine";
import { computePriorityFloodFlow } from "./heightmapHydrology";

export interface LandscapeEvolutionOptions {
  steps: number;
  seed: number;
  /** How fast a stream cuts: per step, over the square root of the cells it drains. */
  incision: number;
  /** Cells whose height is given (valley floors, the sea): the land around drains to them. */
  base: Uint8Array;
  /** Rock's resistance at a cell and its present height, 0 (soft) to 1 (hard): slows the wear, steepens the slope. */
  hardnessAt: (index: number, height: number) => number;
  /** Steepest slope (rise over run) soft and hard rock stands at. */
  softSlope: number;
  hardSlope: number;
  /** Land a stream must drain before it cuts, m²: below it water runs off in sheets and slopes stay smooth. */
  channelArea: number;
  /** How far creep moves a soft cell towards its neighbours' mean per step, 0 to 1. */
  creep: number;
}

const HARD_ROCK_WEAR = 0.12;
const SLOT_WALL_SLOPE = 0.4;
const DC = [1, 0, -1, 0, 1, -1, -1, 1];
const DR = [0, 1, 0, -1, 1, 1, -1, -1];

/** Wear `grid` down in place. Its border keeps its height: lay the grid wider than what is kept of it. */
export function evolveLandscape(grid: HeightmapGrid, options: LandscapeEvolutionOptions): void {
  const { elevations, columns, rows, spacingMeters } = grid,
    { incision, base, hardnessAt, softSlope, hardSlope, creep } = options,
    count = elevations.length,
    quiet = Math.sqrt(options.channelArea) / spacingMeters,
    drained = new Float32Array(count),
    before = new Float32Array(count),
    hard = new Float32Array(count),
    to = new Int32Array(count);
  for (let step = 0; step < options.steps; step++) {
    const { filled, order } = computePriorityFloodFlow(grid, base);
    // Hollows no water leaves are filled, as they silt up.
    elevations.set(filled);
    drained.fill(1);
    // Down the lattice's eight bearings alone, streams run in parallel combs. Weighing each bearing by chance, afresh
    // every step, lets them wander and join (Fairfield and Leymarie 1991).
    for (let i = 0; i < count; i++) {
      const q = i % columns,
        r = (i - q) / columns;
      to[i] = -1;
      hard[i] = hardnessAt(i, elevations[i]);
      if (base[i] || q === 0 || r === 0 || q === columns - 1 || r === rows - 1) continue;
      let steepest = 0;
      for (let k = 0; k < 8; k++) {
        const j = i + DR[k] * columns + DC[k],
          fall = filled[i] - filled[j];
        if (fall <= 0) continue;
        const chance = 0.5 + 0.5 * valueNoise2d(q * 7 + k, r * 7 + step * 131, options.seed),
          slope = fall * (k < 4 ? 1 : 1 / (1 + chance));
        if (slope > steepest) {
          steepest = slope;
          to[i] = j;
        }
      }
    }
    for (let o = count - 1; o >= 0; o--) if (to[order[o]] >= 0) drained[to[order[o]]] += drained[order[o]];
    for (const i of order) {
      const j = to[i];
      if (j < 0) continue;
      const run = Math.abs(j - i) === 1 || Math.abs(j - i) === columns ? spacingMeters : spacingMeters * Math.SQRT2,
        power = Math.max(0, Math.sqrt(drained[i]) - quiet),
        cut = (incision * (1 - (1 - HARD_ROCK_WEAR) * hard[i]) * power * spacingMeters) / run,
        worn = (elevations[i] + cut * elevations[j]) / (1 + cut);
      elevations[i] = Math.min(worn, elevations[j] + (softSlope + (hardSlope - softSlope) * hard[i]) * run);
    }
    before.set(elevations);
    for (let r = 2; r < rows - 2; r++)
      for (let q = 2; q < columns - 2; q++) {
        const i = r * columns + q;
        if (base[i]) continue;
        const near = (before[i - 1] + before[i + 1] + before[i - columns] + before[i + columns]) / 6,
          far =
            (before[i - columns - 1] + before[i - columns + 1] + before[i + columns - 1] + before[i + columns + 1]) /
            12;
        const bend = near + far - before[i];
        elevations[i] += creep * (bend > 0 ? 1 : 1 - 0.8 * hard[i]) * bend;
        // Alone, a stream in hard rock saws a slot one cell wide. Its two walls fall in; a cliff, high on one side
        // only, stands.
        for (const across of [1, columns, columns + 1, columns - 1]) {
          const run = spacingMeters * (across === 1 || across === columns ? 1 : Math.SQRT2);
          for (const reach of [1, 2])
            elevations[i] = Math.max(
              elevations[i],
              Math.min(before[i - across * reach], before[i + across * reach]) - SLOT_WALL_SLOPE * run * reach
            );
        }
      }
  }
}
