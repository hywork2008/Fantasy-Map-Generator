import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { buildTerrainArchetypePlan } from "@/city-editor/generators/vector/terrain/terrainArchetypes";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { TERRAIN_ARCHETYPES } from "@/city-editor/types/generationSettings";
import { generateVectorTerrain } from "./terrainGeneration";

const AUDIT_SEEDS = ["s1", "s2", "s3"] as const;

describe("Terrain mode §7 audit suite (Phase T5)", () => {
  it("meets all §7.1 common hydrology, performance, and validation budgets across 12 archetypes x 3 seeds", () => {
    // Warm up JIT once before measuring individual generations.
    generateVectorTerrain(undefined, { seed: "audit-warmup", terrainGeneration: { archetype: "rolling-hills" } });

    const computeTimesMs: number[] = [];
    const thalwegOffsetsM: number[] = [];

    for (const archetype of TERRAIN_ARCHETYPES) {
      for (const seedTag of AUDIT_SEEDS) {
        const seed = `t5-audit-${archetype}-${seedTag}`;
        const t0 = performance.now();
        const { document: doc } = generateVectorTerrain(undefined, {
          seed,
          terrainGeneration: { archetype }
        });
        const elapsedMs = performance.now() - t0;
        computeTimesMs.push(elapsedMs);

        expect(elapsedMs, `${seed} generationComputeMs`).toBeLessThanOrEqual(300);
        expect(validateVectorDocument(doc), `${seed} docValidationErrors`).toEqual([]);

        const relief = doc.environment?.relief;
        expect(relief).toBeDefined();
        expect(relief!.channelMode).toBe("follow-heightmap");
        expect(relief!.shoreMode).toBe("heightmap-level");
        expect(JSON.stringify(relief).length, `${seed} reliefJsonChars`).toBeLessThanOrEqual(150_000);

        const terrain = vectorTerrain(doc);
        const rivers = Object.values(doc.paths).filter(p => p.role === "river");
        if (
          [
            "alluvial-plain",
            "rolling-hills",
            "omega-meander",
            "deep-gorge",
            "escarpment-cliff",
            "mountain-range"
          ].includes(archetype)
        ) {
          expect(rivers.length, `${seed} riverCount`).toBeGreaterThanOrEqual(1);
        }
        if (archetype === "river-confluence") {
          expect(rivers.length, `${seed} confluence riverCount`).toBe(2);
        }

        for (const river of rivers) {
          const pts = samplePath(river).map(s => s.point);
          const step = Math.max(1, Math.floor(pts.length / 40));
          let prev = Infinity;
          let offSum = 0;
          let count = 0;

          for (let i = 0; i < pts.length; i += step) {
            const p = pts[i];
            const h = terrain.heightAt(p);
            expect(h, `${seed}/${river.id} monotonic`).toBeLessThanOrEqual(prev + 0.05);
            prev = h;

            const p0 = pts[Math.max(0, i - step)];
            const p1 = pts[Math.min(pts.length - 1, i + step)];
            const tx = p1[0] - p0[0];
            const ty = p1[1] - p0[1];
            const len = Math.hypot(tx, ty) || 1;
            const nx = -ty / len;
            const ny = tx / len;
            let minCrossH = h;
            for (let d = -30; d <= 30; d += 3) {
              const ch = terrain.heightAt([p[0] + nx * d, p[1] + ny * d]);
              if (ch < minCrossH) minCrossH = ch;
            }
            offSum += Math.max(0, h - minCrossH);
            count++;
          }
          if (count > 0) thalwegOffsetsM.push(offSum / count);
        }
      }
    }

    computeTimesMs.sort((a, b) => a - b);
    const medianMs = computeTimesMs[Math.floor(computeTimesMs.length / 2)];
    const meanThalwegOffset = thalwegOffsetsM.reduce((sum, v) => sum + v, 0) / Math.max(1, thalwegOffsetsM.length);
    expect(medianMs).toBeLessThanOrEqual(150);
    expect(meanThalwegOffset).toBeLessThanOrEqual(1.5);
  });

  it("satisfies §7.2 morphological criteria across omega-meander, coastal-pass, mountain-pass, deep-gorge, and lakeside", () => {
    for (const seedTag of AUDIT_SEEDS) {
      // 1. omega-meander: cumulative turn >= 200 deg and core relief >= 35 m (upland default)
      const omega = generateVectorTerrain(undefined, {
        seed: `t5-audit-omega-meander-${seedTag}`,
        terrainGeneration: { archetype: "omega-meander", rotationDegrees: 0 }
      }).document;
      const omegaTerrain = vectorTerrain(omega);
      const omegaRiver = Object.values(omega.paths).find(p => p.role === "river")!;
      expect(omegaRiver).toBeDefined();
      const omegaPts = samplePath(omegaRiver).map(s => s.point);
      const coarsePts = [omegaPts[0]];
      for (const p of omegaPts) {
        const last = coarsePts[coarsePts.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 20) coarsePts.push(p);
      }
      let turnRad = 0;
      for (let i = 1; i < coarsePts.length - 1; i++) {
        const ax = coarsePts[i][0] - coarsePts[i - 1][0];
        const ay = coarsePts[i][1] - coarsePts[i - 1][1];
        const bx = coarsePts[i + 1][0] - coarsePts[i][0];
        const by = coarsePts[i + 1][1] - coarsePts[i][1];
        turnRad += Math.atan2(Math.abs(ax * by - ay * bx), ax * bx + ay * by);
      }
      expect((turnRad * 180) / Math.PI).toBeGreaterThanOrEqual(200);
      const minRiverBed = Math.min(...omegaPts.map(p => omegaTerrain.heightAt(p)));
      expect(omegaTerrain.heightAt([0, 35]) - minRiverBed).toBeGreaterThanOrEqual(35);

      // 2. coastal-pass: bottleneck width 20..80 m and continuous walkable corridor (grade <= 0.2)
      const passSeed = `t5-audit-coastal-pass-${seedTag}`;
      const passPlan = buildTerrainArchetypePlan(passSeed, 1200, { archetype: "coastal-pass" }, 1);
      const passDoc = generateVectorTerrain(undefined, {
        seed: passSeed,
        terrainGeneration: { archetype: "coastal-pass" }
      }).document;
      const passTerrain = vectorTerrain(passDoc);
      const pb = passPlan.passBand!;
      let minPassWidth = Infinity;
      let maxCorridorGrade = 0;
      let prevH: number | null = null;
      for (let along = -420; along <= 420; along += 10) {
        let dryFlat = 0;
        for (let across = pb.centerCoord - 120; across <= pb.centerCoord + 120; across += 4) {
          const p: [number, number] = pb.axis === "x" ? [across, along] : [along, across];
          const isWater = passTerrain.waterAt(p) !== null;
          const h = passTerrain.heightAt(p);
          const slope =
            Math.hypot(
              passTerrain.heightAt([p[0] + 2, p[1]]) - passTerrain.heightAt([p[0] - 2, p[1]]),
              passTerrain.heightAt([p[0], p[1] + 2]) - passTerrain.heightAt([p[0], p[1] - 2])
            ) / 4;
          if (!isWater && slope < 0.7 && h < 20) dryFlat += 4;
        }
        if (dryFlat < minPassWidth) minPassWidth = dryFlat;
        const cp: [number, number] = pb.axis === "x" ? [pb.centerCoord, along] : [along, pb.centerCoord];
        const ch = passTerrain.heightAt(cp);
        if (prevH !== null) maxCorridorGrade = Math.max(maxCorridorGrade, Math.abs(ch - prevH) / 10);
        prevH = ch;
      }
      expect(minPassWidth).toBeGreaterThanOrEqual(20);
      expect(minPassWidth).toBeLessThanOrEqual(80);
      expect(maxCorridorGrade).toBeLessThanOrEqual(0.2);

      // 3. mountain-pass: flanking walls >= 30 m above saddle, pass corridor width 25..90 m
      const mPass = generateVectorTerrain(undefined, {
        seed: `t5-audit-mountain-pass-${seedTag}`,
        terrainGeneration: { archetype: "mountain-pass", rotationDegrees: 0 }
      }).document;
      const mTerrain = vectorTerrain(mPass);
      const saddleH = mTerrain.heightAt([0, 0]);
      let leftPeak = -Infinity;
      let rightPeak = -Infinity;
      for (let y = -120; y <= 220; y += 20) {
        for (let x = 140; x <= 400; x += 20) {
          leftPeak = Math.max(leftPeak, mTerrain.heightAt([-x, y]));
          rightPeak = Math.max(rightPeak, mTerrain.heightAt([x, y]));
        }
      }
      expect(leftPeak - saddleH).toBeGreaterThanOrEqual(30);
      expect(rightPeak - saddleH).toBeGreaterThanOrEqual(30);
      let passCorridorWidth = 0;
      for (let x = -120; x <= 120; x += 4) {
        if (mTerrain.heightAt([x, 0]) <= saddleH + 18) passCorridorWidth += 4;
      }
      expect(passCorridorWidth).toBeGreaterThanOrEqual(25);
      expect(passCorridorWidth).toBeLessThanOrEqual(90);

      // 4. deep-gorge: rim relief >= 80 m (mountain default)
      const gorge = generateVectorTerrain(undefined, {
        seed: `t5-audit-deep-gorge-${seedTag}`,
        terrainGeneration: { archetype: "deep-gorge" }
      }).document;
      const gorgeSummary = gorge.context.terrainSummary!;
      expect(gorgeSummary.maxElevationMeters - gorgeSummary.minElevationMeters).toBeGreaterThanOrEqual(80);

      // 5. lakeside: >= 1 lake covering 5%..45% of map area
      const lakeDoc = generateVectorTerrain(undefined, {
        seed: `t5-audit-lakeside-${seedTag}`,
        terrainGeneration: { archetype: "lakeside" }
      }).document;
      const lakes = (lakeDoc.site?.water ?? []).filter(w => !w.riverPathId && w.id.includes("lake"));
      expect(lakes.length).toBeGreaterThanOrEqual(1);
      const lakeArea = lakes.reduce((sum, w) => sum + w.polygons.reduce((s2, p) => s2 + regionArea(p), 0), 0);
      const lakeAreaPct = (lakeArea / (1200 * 1200)) * 100;
      expect(lakeAreaPct).toBeGreaterThanOrEqual(5);
      expect(lakeAreaPct).toBeLessThanOrEqual(45);
    }
  });
});
