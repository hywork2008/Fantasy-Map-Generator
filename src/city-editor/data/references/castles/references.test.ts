import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { VectorReliefLatticePart } from "@/city-editor/types/vector/relief";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import index from "./index.json";

// Reference castles of docs/plan/ce-meshless-real-castle-references.md, as scripts/bakeCastleReference.mts wrote them.
const baked = index.castles.filter(castle => "baked" in castle);

describe("reference castles", () => {
  it.each(baked.map(castle => [castle.id, castle] as const))("%s is a valid document over its frame", (id, castle) => {
    const doc = JSON.parse(readFileSync(join(import.meta.dirname, `${id}.json`), "utf8"));
    assertVectorDocument(doc);
    expect(doc.frame.extentMeters).toBe(castle.frameMeters);
    const lattice = doc.environment?.relief?.parts[0] as VectorReliefLatticePart;
    expect(lattice.kind).toBe("lattice");
    expect((lattice.columns - 1) * lattice.spacingMeters).toBe(castle.frameMeters);
    expect(lattice.origin).toEqual([-castle.frameMeters / 2, -castle.frameMeters / 2]);
    expect(index.sources[castle.source as keyof typeof index.sources]).toBeDefined();
    // AGENTS.md「水辺の都市と城壁」: no wall more than 2 m into still water.
    expect(detectWallWaterViolations(doc, 2)).toEqual([]);
  });
});
