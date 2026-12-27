import type { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { TerrainRiverCorridor } from "@/city-editor/types/terrain";

/**
 * The drawn banks of the rivers on natural relief. The planned ground steps straight down from the bank's edge to the
 * bed at the water's edge. A surface that ends at that edge (a meadow) has its vertices a hair to one side or the other,
 * so they would fall to the bed or stay on the bank at random and the shore would look like piano keys. The drawing
 * runs the bank down under the water instead: the ground is continuous across the water's edge, and the waterline lies
 * on an even slope that a beach can be painted on.
 */
type PlannedTerrain = ReturnType<typeof vectorTerrain>;

/** How far the drawn bank runs out under the water for each metre it falls to the bed. */
const BANK_RUN_PER_METER = 2;
/** The bank takes at most this share of the river's half width, so a brook keeps its bed. */
const BANK_WIDTH_SHARE = 0.5;

/** A point this far outside the water's edge still counts as on it. */
const EDGE_METERS = 0.05;

const riseOf = (river: TerrainRiverCorridor) => (river.bank.kind === "slope" ? (river.bank.lipMeters ?? 0) : 0);
const runOf = (rise: number, half: number) => Math.min(rise * BANK_RUN_PER_METER, half * BANK_WIDTH_SHARE);

/** The planned terrain with its rivers' banks drawn as slopes; only the ground under the rivers' water differs. */
export function withRiverBanks(terrain: PlannedTerrain): PlannedTerrain {
  const rivers = terrain.relief ? terrain.rivers.filter(river => riseOf(river) > 0) : [];
  if (!rivers.length) return terrain;
  return {
    ...terrain,
    heightAt: p => {
      const ground = terrain.heightAt(p);
      let bank = Infinity;
      for (const river of rivers) {
        const station = terrain.riverStation(river, p);
        if (!station || station.distance > station.width / 2 + EDGE_METERS) continue;
        const half = station.width / 2,
          // On the edge itself, rounding must not decide between the bank and the bed.
          inside = Math.max(0, half - station.distance),
          rise = riseOf(river),
          run = runOf(rise, half);
        // Well inside one river, a point near another's edge is a mouth, not a bank.
        if (inside >= run) return ground;
        bank = Math.min(bank, station.bed + rise * (1 - inside / run));
      }
      // A quay's wall stands straight in the water, and the sea has a shore of its own.
      if (bank <= ground || bank === Infinity || terrain.inStandingWater(p) || terrain.nearQuay(p)) return ground;
      return bank;
    }
  };
}

/** Points along both drawn banks of every river, no further apart than `spacing`, for a ground lattice to refine at. */
export function riverBankPoints(terrain: PlannedTerrain, spacing: number): Point[] {
  const points: Point[] = [];
  if (!terrain.relief) return points;
  for (const river of terrain.rivers) {
    const rise = riseOf(river),
      line = river.centerline;
    if (rise <= 0) continue;
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-6) continue;
      const normal: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length],
        steps = Math.ceil(length / spacing);
      for (let k = 0; k <= steps; k++) {
        const t = k / steps,
          half = (river.widthsMeters[i] + (river.widthsMeters[i + 1] - river.widthsMeters[i]) * t) / 2,
          run = runOf(rise, half),
          across = Math.max(1, Math.ceil(run / spacing));
        for (const side of [1, -1])
          for (let j = 0; j <= across; j++) {
            const d = (half - (run * j) / across) * side;
            points.push([a[0] + (b[0] - a[0]) * t + normal[0] * d, a[1] + (b[1] - a[1]) * t + normal[1] * d]);
          }
      }
    }
  }
  return points;
}
