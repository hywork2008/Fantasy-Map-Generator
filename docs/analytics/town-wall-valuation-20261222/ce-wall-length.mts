// Town walls City Editor draws against the 2 pi r of the settlement value (docs/analytics/town-wall-valuation-20261222.md §3).
// Usage (repo root): npx tsx --import ./scripts/lib/rawLoader.mts <this> <population,...> [ellipse|polygon|rectangle|bastioned]
import { generateCeMeshlessCity, type WallOption } from "../../../scripts/lib/ceVectorGenerator";
import { samplePath } from "../../../src/city-editor/generators/vector/geometry/sampling";
import { occupancyRadiusMeters } from "../../../src/utils/cultureLotOccupancy";
import { residentialStoreys } from "../../../src/utils/urbanMorphology";

const period = "highMedieval";
const wall = (process.argv[3] ?? "ellipse") as WallOption;
for (const population of process.argv[2].split(",").map(Number)) {
  const estimate = 2 * Math.PI * occupancyRadiusMeters(population, 0.8, { walls: 1 }, Math.max(1, residentialStoreys(period).standard - 1));
  for (const seed of ["wall-a", "wall-b", "wall-c"]) {
    try {
      const { document: doc } = generateCeMeshlessCity({ seed, population, historicalPeriod: period, wall, rivers: "none", coast: "none", port: false, castle: false, plaza: true, temple: true, shanty: false, plotFabric: "compact", lotOccupancy: 0.8 });
      const lengths = Object.values(doc.paths).filter(p => p.role === "wall").map(p => {
        const points = samplePath(p).map(s => s.point);
        return points.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - points[i][0], q[1] - points[i][1]), 0);
      });
      const drawn = lengths.reduce((a, b) => a + b, 0);
      console.log(JSON.stringify({ wall, population, seed, paths: lengths.length, drawn: Math.round(drawn), estimate: Math.round(estimate), ratio: +(drawn / estimate).toFixed(2), gates: Object.keys(doc.connections?.gates ?? {}).length }));
    } catch (error) {
      console.log(JSON.stringify({ wall, population, seed, error: String(error).slice(0, 120) }));
    }
  }
}
process.exit(0);
