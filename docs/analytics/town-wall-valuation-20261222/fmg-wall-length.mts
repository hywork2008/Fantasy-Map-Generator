// Town walls City Editor draws for the walled towns of a map, handed over as FMG does, against the 2 pi r of the
// settlement value (docs/analytics/town-wall-valuation-20261222.md §6).
// Usage (repo root): npx tsx --import ./scripts/lib/rawLoader.mts <this> <map.fmg> [towns=12] [full]
import { readFileSync } from "node:fs";
import { meshlessHandoffRequest } from "../../../src/city-editor/services/analysis/meshlessCityPerformance";
import { dispatchVectorUrban } from "../../../src/city-editor/generators/vector/generation/dispatch";
import { generateVectorSkeleton } from "../../../src/city-editor/generators/vector/generation/pipeline";
import { samplePath } from "../../../src/city-editor/generators/vector/geometry/sampling";
import { parseIncomingPayload } from "../../../src/city-editor/services/io/incomingCity";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getBurgPeople } from "../../../src/extensions/economy/generators/fortValuation";
import { burgRoadCityRadiusMeters } from "../../../src/services/burgRoadProjection";
import { getHandoffSiteDescriptor } from "../../../src/services/burgSiteDescriptor";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const [file, count = "12", full] = process.argv.slice(2);
const bytes = readFileSync(file);
await loadWorld(createNodeSimulationHost(), new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const world = getWorldContext() as any;
const walled = world.pack.burgs.filter((b: any) => b?.i && !b.removed && b.group !== "fort" && b.walls).sort((a: any, b: any) => a.population - b.population);
const n = Math.min(Number(count), walled.length);
const picked = Array.from({ length: n }, (_, i) => walled[Math.floor(((i + 0.5) * walled.length) / n)]);
const length = (points: number[][]) => points.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - points[i][0], q[1] - points[i][1]), 0);
const map = file.split("/").pop();
for (const b of picked) {
  const people = Math.round(getBurgPeople(b));
  const estimate = 2 * Math.PI * burgRoadCityRadiusMeters(world.pack, b, people, world.options?.historicalPeriod);
  const base = { map, burg: b.i, group: b.group, people, citadel: !!b.citadel, sea: !!b.waterAccess?.sea, river: !!b.waterAccess?.river, estimate: Math.round(estimate) };
  const share = JSON.stringify(parseIncomingPayload(JSON.stringify(getHandoffSiteDescriptor(b.i))));
  for (const facilities of [true, false]) {
    const t = performance.now();
    try {
      const { source, task } = meshlessHandoffRequest(share, { facilityLayout: facilities ? "population" : undefined } as any);
      let doc: any = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true }).document;
      if (full) doc = dispatchVectorUrban(doc, { kind: "city", settings: task.settings, urban: task.urban, landUse: false });
      const walls = Object.values(doc.paths).filter((p: any) => p.role === "wall").map((p: any) => ({ id: p.id, m: Math.round(length(samplePath(p).map(s => s.point) as any)) }));
      console.log(JSON.stringify({ ...base, facilities, shape: (task.settings as any).wall, settlement: (task.settings as any).settlement, walls, gates: Object.keys(doc.connections?.gates ?? {}).length, ms: Math.round(performance.now() - t) }));
    } catch (error) {
      console.log(JSON.stringify({ ...base, facilities, error: String(error).slice(0, 160), ms: Math.round(performance.now() - t) }));
    }
  }
}
process.exit(0);
