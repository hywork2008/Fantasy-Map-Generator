import fs from "node:fs";
import path from "node:path";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { verifyCeImportFidelity } from "@/city-simulator/core/ceImportVerify";

const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const strictMode = args.includes("--strict");
const fileArg = args.find(a => !a.startsWith("--"));

if (!fileArg) {
  console.error("Usage: npx tsx scripts/verify-cs-import.ts <vector-city.json> [--json] [--strict]");
  process.exit(2);
}

const resolved = path.resolve(fileArg);
const raw = fs.readFileSync(resolved, "utf8");
const parsed = JSON.parse(raw) as Partial<VectorCityDocument>;
if (parsed.format !== "fmg-vector-city") {
  console.error(`Unsupported document format: ${String(parsed.format)} (expected fmg-vector-city)`);
  process.exit(2);
}

const report = verifyCeImportFidelity(parsed as VectorCityDocument);

if (jsonMode) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const status = report.ok ? "PASS" : "DIFF DETECTED";
  console.log(`=== CS Import Fidelity Report [${status}] ===`);
  console.log(`File: ${resolved}`);
  console.log(`City: ${report.title}`);
  console.log(
    `CE Roads: ${report.ceRoadSegments.total} segs (conn=${report.ceRoadSegments.connection}, street=${report.ceRoadSegments.street}, lane=${report.ceRoadSegments.lane})`
  );
  console.log(
    `CS Graph: ${report.csGraph.nodes} nodes, ${report.csGraph.edges} edges, ${report.csGraph.components} components (main=${report.csGraph.largestComponentNodes}/${report.csGraph.nodes}, ${(report.csGraph.largestComponentRatio * 100).toFixed(1)}%)`
  );
  console.log(
    `Missing CE Roads (> ${report.toleranceMeters}m): ${report.missingRoads.count} segs (${report.missingRoads.totalLengthMeters}m) [conn=${report.missingRoads.bySource.connection}, street=${report.missingRoads.bySource.street}, lane=${report.missingRoads.bySource.lane}]`
  );
  if (report.missingRoads.samples.length > 0) {
    for (const m of report.missingRoads.samples.slice(0, 8)) {
      console.log(
        `  - [${m.source}] CE(${m.ceMidpoint[0]}, ${m.ceMidpoint[1]}) len=${m.lengthMeters}m dist=${m.nearestCsEdgeDistMeters}m`
      );
    }
  }
  console.log(
    `Phantom / Distorted CS Edges (> ${report.toleranceMeters}m): ${report.phantomEdges.count} edges (${report.phantomEdges.totalLengthMeters}m)`
  );
  if (report.phantomEdges.samples.length > 0) {
    for (const p of report.phantomEdges.samples.slice(0, 8)) {
      console.log(
        `  - edge#${p.edgeId} CE(${p.ceMidpoint[0]}, ${p.ceMidpoint[1]}) len=${p.lengthMeters}m dist=${p.nearestCeRoadDistMeters}m`
      );
    }
  }
  console.log(`Unbridged River Crossings: ${report.unbridgedRiverCrossings.length}`);
  for (const c of report.unbridgedRiverCrossings) {
    console.log(
      `  - edge#${c.edgeId} CE(${c.ceA[0]},${c.ceA[1]})->(${c.ceB[0]},${c.ceB[1]}) nearestBridge=${c.nearestBridgeDistMeters}m`
    );
  }
  console.log(`Wall Over Water: ${report.wallWaterViolations.length}`);
  for (const w of report.wallWaterViolations) {
    console.log(
      `  - [${w.kind}] ${w.wallId} in ${w.waterId}: submerged=${w.submergedLengthMeters}m maxDepth=${w.maxDepthMeters}m CE(${w.ceSample[0]}, ${w.ceSample[1]})`
    );
  }
  console.log(
    `Facilities: ${report.facilities.importedShops} imported, ${report.facilities.unmappedPlacements.length} unmapped | Housing: ${report.housing.importedHouses}/${report.housing.originalHouses} (pop ${report.housing.totalPopulation})`
  );
  console.log(
    `Timings: import=${report.timingsMs.importMs}ms, coverage=${report.timingsMs.coverageMs}ms, nextHops=${report.timingsMs.nextHopsMs}ms`
  );
}

if (strictMode && !report.ok) {
  process.exit(1);
}
