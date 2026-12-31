import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { showCastlePlacement } from "@/city-editor/generators/vector/showCastles";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { FORT_FACILITY_MANIFEST } from "./fortFacilityManifest";
import { SHOW_CASTLES, showCastleOf, showCastlePart, showCastlePlan } from "./showCastles";

const REFERENCES = join(import.meta.dirname, "../../city-editor/data/references/castles");

describe("show castles", () => {
  it("lists every show castle built, each with a ground plan inside its model", () => {
    const parts = FORT_FACILITY_MANIFEST.parts.filter(part => part.id.startsWith("show.")).map(part => part.id);
    expect(parts.sort()).toEqual(SHOW_CASTLES.map(castle => `show.${castle.id}`).sort());
    for (const castle of SHOW_CASTLES) {
      const { min, max } = showCastlePart(castle).bounds;
      for (const [x, y] of showCastlePlan(castle).flatMap(p => p.outer)) {
        expect(x).toBeGreaterThan(min[0] - 0.5);
        expect(x).toBeLessThan(max[0] + 0.5);
        expect(-y).toBeGreaterThan(min[2] - 0.5);
        expect(-y).toBeLessThan(max[2] + 0.5);
      }
    }
  });

  it.each(SHOW_CASTLES.map(castle => [castle.id, castle] as const))(
    "%s stands on its own reference terrain as its parts file says",
    (id, castle) => {
      const read = (name: string) => JSON.parse(readFileSync(join(REFERENCES, name), "utf8")),
        doc = read(`${id}.json`) as VectorCityDocument,
        { position, facingDegrees } = read(`${id}.parts.json`).showCastle,
        placed = Object.values(doc.placements).filter(p => showCastleOf(p.modelId));
      // A model rebuilt with another plan must be laid again (scripts/placeShowCastles.mts).
      expect(placed).toEqual([showCastlePlacement(castle, `reference:${id}`, position, facingDegrees, "manual")]);
    }
  );
});
