/**
 * R4 of the real castles' references (docs/plan/ce-meshless-real-castle-references.md §7): the ground outside each
 * traced curtain, measured as the scarp audit measures generated forts (`fortCurtainMetrics.ts`), so the two can be
 * set side by side by landform.
 *
 *   CE_CASTLE_REF_OUT=docs/analytics/ce-meshless-real-castle-references-r4-20261219.json \
 *     npx vitest run src/city-editor/data/references/castles/referenceAudit.cli.test.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { it } from "vitest";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { curtainMetrics, densify } from "@/city-editor/generators/vector/validation/fortCurtainMetrics";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import index from "./index.json";

const OUT = process.env.CE_CASTLE_REF_OUT;

it.skipIf(!OUT)(
  "measures the ground outside the real castles' curtains (R4)",
  () => {
    const rows: Record<string, unknown>[] = [];
    for (const castle of index.castles) {
      if (!("baked" in castle)) continue;
      const doc = JSON.parse(
        readFileSync(join(import.meta.dirname, `${castle.id}.json`), "utf8")
      ) as VectorCityDocument;
      const summary = doc.context.terrainSummary;
      for (const circuit of Object.values(doc.connections.circuits)) {
        const path = doc.paths[circuit.pathId];
        if (!path) continue;
        const ring = samplePath(path).map(sample => sample.point);
        if (ring.length > 2 && Math.hypot(ring[0][0] - ring.at(-1)![0], ring[0][1] - ring.at(-1)![1]) < 1e-6)
          ring.pop();
        const gates = Object.values(doc.connections.gates)
          .filter(gate => gate.wallPathId === circuit.pathId)
          .map(gate => doc.connections.nodes[gate.nodeId]?.position)
          .filter((p): p is Point => Boolean(p));
        rows.push({
          castle: castle.id,
          archetype: castle.archetype,
          reliefClass: summary?.reliefClass,
          wall: circuit.pathId,
          // A ward inside another (`parentCircuitId`) is not the outermost curtain a generated fort's is compared with.
          inner: Boolean(circuit.parentCircuitId),
          gates: gates.length,
          curtainMeters: Math.round(densify(ring, 1, true).length),
          ...curtainMetrics(doc, ring, gates)
        });
      }
    }
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(
      OUT!,
      `${JSON.stringify({ design: "docs/plan/ce-meshless-real-castle-references.md", rows }, null, 1)}\n`
    );
  },
  600_000
);
