import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FORTIFICATION_MANIFEST } from "@/buildings/fortifications/fortificationManifest";
import { FORT_FACILITY_CATALOG } from "@/city-editor/generators/vector/generation/fortFacilities";
import {
  FORT_FACILITY_FILES_LIMIT_BYTES,
  FORT_FACILITY_MANIFEST,
  FORT_FACILITY_TRIANGLE_BUDGETS,
  fortFacilityPart,
  SHOW_CASTLE_TRIANGLE_BUDGETS
} from "./fortFacilityManifest";

const MODELS = resolve(__dirname, "../../../public/models/fort-facilities");

describe("fort part manifest", () => {
  const { parts, materials } = FORT_FACILITY_MANIFEST;

  it("matches the files byte for byte and stays within the folder's limit", () => {
    for (const entry of [...parts, ...Object.values(materials).flatMap(m => Object.values(m.textures))]) {
      const bytes = readFileSync(join(MODELS, entry.file));
      expect(bytes.byteLength, entry.file).toBe(entry.bytes);
      expect(createHash("sha256").update(bytes).digest("hex"), entry.file).toBe(entry.sha256);
    }
    const files = readdirSync(MODELS, { recursive: true }).map(name => statSync(join(MODELS, String(name))));
    expect(files.reduce((sum, file) => sum + (file.isFile() ? file.size : 0), 0)).toBeLessThanOrEqual(
      FORT_FACILITY_FILES_LIMIT_BYTES
    );
  });

  it("gives every part known materials and LODs within budget", () => {
    for (const part of parts) {
      const budgets = part.id.startsWith("show.") ? SHOW_CASTLE_TRIANGLE_BUDGETS : FORT_FACILITY_TRIANGLE_BUDGETS;
      expect(part.lods).toHaveLength(budgets.length);
      part.lods.forEach((lod, i) => {
        expect(lod.triangles, `${part.id} ${lod.name}`).toBeLessThanOrEqual(budgets[i]);
        for (const [id, mesh] of Object.entries(lod.meshes)) {
          expect(materials[id] ?? FORTIFICATION_MANIFEST.materials[id], `${part.id} ${id}`).toBeDefined();
          expect(mesh.triangles, `${part.id} ${lod.name} ${id}`).toBeGreaterThan(0);
        }
      });
    }
  });

  it("models every building of the catalogue at its size, on its own footing", () => {
    for (const spec of Object.values(FORT_FACILITY_CATALOG)) {
      // The gates and the ways in are drawn from the castle's own works, in pieces.
      if (spec.category === "approach" || spec.id.startsWith("fort.gatehouse.")) continue;
      const part = fortFacilityPart(spec.id)!;
      expect(part, spec.id).toBeDefined();
      expect(part.size, spec.id).toEqual([spec.widthMeters, spec.heightMeters, spec.depthMeters]);
      const { min, max } = part.bounds;
      expect(min[1], spec.id).toBeCloseTo(-2, 1);
      // Eaves, steps and stacks may stand out by half a metre.
      expect(Math.max(-min[0], max[0]), spec.id).toBeLessThanOrEqual(spec.widthMeters / 2 + 0.5);
      expect(Math.max(-min[2], max[2]), spec.id).toBeLessThanOrEqual(spec.depthMeters / 2 + 0.5);
      expect(max[1], spec.id).toBeGreaterThan(spec.heightMeters - 0.3);
    }
  });
});
