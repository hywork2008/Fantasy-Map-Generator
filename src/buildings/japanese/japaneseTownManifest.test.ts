import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FORTIFICATION_MANIFEST } from "@/buildings/fortifications/fortificationManifest";
import { FORT_FACILITY_MANIFEST } from "@/buildings/fortresses/fortFacilityManifest";
import {
  fittedJapanesePart,
  JAPANESE_HALL_TRIANGLE_BUDGETS,
  JAPANESE_PAGODA_TRIANGLE_BUDGETS,
  JAPANESE_TOWN_FILES_LIMIT_BYTES,
  JAPANESE_TOWN_KINDS,
  JAPANESE_TOWN_MANIFEST,
  JAPANESE_TOWN_TRIANGLE_BUDGETS
} from "./japaneseTownManifest";

const MODELS = resolve(__dirname, "../../../public/models/japanese-town");
/** Eaves, steps and what stands before a house reach this far beyond its walls. */
const REACH_METERS = 3.3;

describe("Japanese town manifest", () => {
  const { parts, materials } = JAPANESE_TOWN_MANIFEST;

  it("matches the files byte for byte and stays within the folder's limit", () => {
    for (const entry of [...parts, ...Object.values(materials).flatMap(m => Object.values(m.textures))]) {
      const bytes = readFileSync(join(MODELS, entry.file));
      expect(bytes.byteLength, entry.file).toBe(entry.bytes);
      expect(createHash("sha256").update(bytes).digest("hex"), entry.file).toBe(entry.sha256);
    }
    const files = readdirSync(MODELS, { recursive: true }).map(name => statSync(join(MODELS, String(name))));
    expect(files.reduce((sum, file) => sum + (file.isFile() ? file.size : 0), 0)).toBeLessThanOrEqual(
      JAPANESE_TOWN_FILES_LIMIT_BYTES
    );
  });

  it("gives every part known materials, LODs within budget and a plan its walls keep to", () => {
    for (const part of parts) {
      const budgets = /temple$|^manor$|^mansion-hall$|^worship-hall$/.test(part.kind)
        ? JAPANESE_HALL_TRIANGLE_BUDGETS
        : part.kind === "pagoda"
          ? JAPANESE_PAGODA_TRIANGLE_BUDGETS
          : JAPANESE_TOWN_TRIANGLE_BUDGETS;
      part.lods.forEach((lod, i) => {
        expect(lod.triangles, `${part.id} ${lod.name}`).toBeLessThanOrEqual(budgets[i]);
        for (const id of Object.keys(lod.meshes))
          expect(
            materials[id] ?? FORT_FACILITY_MANIFEST.materials[id] ?? FORTIFICATION_MANIFEST.materials[id],
            `${part.id} ${id}`
          ).toBeDefined();
      });
      const { min, max } = part.bounds,
        [width, height, depth] = part.size;
      expect(Math.max(-min[0], max[0]), part.id).toBeLessThan(width / 2 + REACH_METERS);
      expect(Math.max(-min[2], max[2]), part.id).toBeLessThan(depth / 2 + REACH_METERS);
      expect(Math.abs(max[1] - height), part.id).toBeLessThan(2);
      // Houses in a row share their side walls: nothing but a timber's thickness passes them.
      if (part.kind === "row-house") expect(Math.max(-min[0], max[0]), part.id).toBeLessThan(width / 2 + 0.1);
    }
  });

  it("has a part for every kind, and takes the nearest in size and trade", () => {
    for (const kind of JAPANESE_TOWN_KINDS) expect(fittedJapanesePart(kind, 5, 8, "a").kind, kind).toBe(kind);
    expect(fittedJapanesePart("town-house", 3.7, 7, "a").size[0]).toBe(3.8);
    expect(fittedJapanesePart("row-house", 11, 10, "a").size[0]).toBe(11.2);
    expect(fittedJapanesePart("shop", 4, 7.6, "a", "dyeing").use).toBe("dyeing");
    expect(fittedJapanesePart("shop", 4, 7.6, "a", "beads").use).toBe("shop");
    const drawn = new Set(Array.from({ length: 40 }, (_, i) => fittedJapanesePart("farmhouse", 8, 4.4, `${i}`).id));
    expect(drawn.size).toBeGreaterThan(1);
  });
});
