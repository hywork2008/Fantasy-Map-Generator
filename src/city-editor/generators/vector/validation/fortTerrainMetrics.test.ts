import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import type { GenerationSettings } from "@/city-editor/types/generation";
import {
  accessRouteMetrics,
  evaluateFortTerrainMetrics,
  guardedArcShare,
  sampleStrongholdReliefMetrics,
  sampleTerrainFieldMetrics
} from "./fortTerrainMetrics";

describe("fortTerrainMetrics (Phase T0)", () => {
  it("reports zero relief, prominence, entropy, valley density and defensibility on flat ground", () => {
    const m = sampleTerrainFieldMetrics(() => 0, [0, 0], 1000);
    expect(m.totalReliefMeters).toBe(0);
    expect(m.prominenceMeters).toBe(0);
    expect(m.defensibleArcShare).toBe(0);
    expect(m.aspectEntropy).toBe(0);
    expect(m.valleyDensity).toBe(0);
    expect(m.localPeakCount).toBe(0);
  });

  it("reports low aspect entropy and near-zero prominence on a uniform planar slope", () => {
    const m = sampleTerrainFieldMetrics(([x]) => x * 0.1, [0, 0], 1200);
    expect(m.totalReliefMeters).toBeGreaterThan(100);
    expect(m.slopedCellShare).toBeGreaterThan(0.9);
    expect(m.aspectEntropy).toBeLessThan(0.05);
    expect(Math.abs(m.prominenceMeters)).toBeLessThan(1);
  });

  it("captures high prominence, defensibility, aspect entropy and a single peak on an isolated hill", () => {
    const m = sampleTerrainFieldMetrics(([x, y]) => 35 * Math.exp(-(x * x + y * y) / (75 * 75)), [0, 0], 1000);
    expect(m.prominenceMeters).toBeGreaterThan(20);
    expect(m.defensibleArcShare).toBeGreaterThan(0.85);
    expect(m.aspectEntropy).toBeGreaterThan(0.9);
    expect(m.localPeakCount).toBe(1);
  });

  it("detects multiple peaks, ridges, valleys and high entropy on ridged valley terrain", () => {
    const heightAt = ([x, y]: [number, number]) => {
      const peakA = 42 * Math.exp(-((x + 140) * (x + 140) + (y - 30) * (y - 30)) / (110 * 110));
      const peakB = 38 * Math.exp(-((x - 160) * (x - 160) + (y + 40) * (y + 40)) / (105 * 105));
      const ridge = 24 * Math.exp(-(y * y) / (85 * 85)) * Math.exp(-(x * x) / (320 * 320));
      const valley = -14 * Math.exp(-((x - 15 * Math.sin(y / 90)) ** 2) / (38 * 38)) - Math.max(0, y + 400) * 0.015;
      return peakA + peakB + ridge + valley;
    };
    const m = sampleTerrainFieldMetrics(heightAt, [0, 0], 1200);
    expect(m.valleyDensity).toBeGreaterThan(0);
    expect(m.localPeakCount).toBeGreaterThanOrEqual(2);
    expect(m.aspectEntropy).toBeGreaterThan(0.7);
    expect(m.ridgeCellShare).toBeGreaterThan(0);
  });

  it("measures flat default standalone fort baseline with zero relief and defensibility when fortTerrain is off", () => {
    const settings: GenerationSettings = {
      ...defaultGenerationSettings(),
      settlementGroup: "fort",
      fortTerrain: "off",
      population: defaultPopulationSettings(250)
    };
    settings.config = withPortTargets({
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
    });
    const editorInput = {
      seed: "t0-flat-default",
      settings,
      frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      lotOccupancy: 1
    };
    const req = vectorCityRequest(
      editorInput,
      {
        ...defaultVectorCityChoices(editorInput),
        seed: "t0-flat-default",
        targetPopulation: 250,
        mode: "medieval-facilities"
      },
      () => {
        throw new Error("editor input expected");
      }
    );
    const doc = dispatchVectorGeneration(req.source, { ...req.task, landUse: false }).document;
    const m = evaluateFortTerrainMetrics(doc);
    expect(m.hasRelief).toBe(false);
    expect(m.totalReliefMeters).toBe(0);
    expect(m.defensibleArcShare).toBe(0);
    expect(m.castlePresent).toBe(true);
  });

  it("generates broad stronghold relief by default when fortTerrain is omitted (auto)", () => {
    const settings: GenerationSettings = {
      ...defaultGenerationSettings(),
      settlementGroup: "fort",
      population: defaultPopulationSettings(250)
    };
    settings.config = withPortTargets({
      ...settings.config,
      rivers: [],
      features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
    });
    const editorInput = {
      seed: "t3-auto-default",
      settings,
      frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      lotOccupancy: 1
    };
    const req = vectorCityRequest(
      editorInput,
      {
        ...defaultVectorCityChoices(editorInput),
        seed: "t3-auto-default",
        targetPopulation: 250,
        mode: "medieval-facilities"
      },
      () => {
        throw new Error("editor input expected");
      }
    );
    const doc = dispatchVectorGeneration(req.source, { ...req.task, landUse: false }).document;
    const m = evaluateFortTerrainMetrics(doc);
    expect(m.hasRelief).toBe(true);
    // The seed draws a lowland moat: a plain that rolls a few metres around its castle's low mound.
    expect(m.totalReliefMeters).toBeGreaterThan(5);
    expect(m.castlePresent).toBe(true);
    expect(doc.environment?.relief?.parts.some(p => p.kind === "lattice" && p.columns >= 65)).toBe(true);
  });
});

describe("stronghold relief metrics (steep-stronghold H0)", () => {
  // A mesa 120 m high with a 40 m summit radius: an 80° cliff on its west half, a 20% slope on its east half.
  const mesa = ([x, y]: [number, number]) => {
    const d = Math.max(0, Math.hypot(x, y) - 40);
    const fall = x < 0 ? d * Math.tan((80 * Math.PI) / 180) : d * 0.2;
    return Math.max(0, 120 - fall);
  };

  it("measures the rise over the hub, the cliff height and the cliff arc on a half-cliffed mesa", () => {
    const m = sampleStrongholdReliefMetrics(mesa, [0, 0], [-500, 0], { radiusMeters: 250, stepMeters: 2 });
    expect(m.castleRiseMeters).toBeCloseTo(120, 0);
    expect(m.maxCliffMeters).toBeGreaterThan(110);
    expect(m.cliffArcShare).toBeGreaterThan(0.4);
    expect(m.cliffArcShare).toBeLessThan(0.6);
    expect(m.steepShare60).toBeGreaterThan(0);
    expect(m.steepShare45).toBeGreaterThanOrEqual(m.steepShare60);
  });

  it("counts the guarded half of the half-cliffed mesa, not its 20% way up (H6 guardedArcShare)", () => {
    const brow = Array.from({ length: 64 }, (_, i): [number, number] => [
      40 * Math.cos((i / 64) * Math.PI * 2),
      40 * Math.sin((i / 64) * Math.PI * 2)
    ]);
    const share = guardedArcShare(brow, [0, 0], mesa);
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it("finds no cliff on a gentle dome", () => {
    const m = sampleStrongholdReliefMetrics(
      ([x, y]) => 40 * Math.exp(-(x * x + y * y) / (200 * 200)),
      [0, 0],
      [300, 0]
    );
    expect(m.maxCliffMeters).toBe(0);
    expect(m.cliffArcShare).toBe(0);
    expect(m.steepShare45).toBe(0);
  });

  it("buckets an approach into cart, mule-track and stair lengths by grade", () => {
    const heightAt = ([x]: [number, number]) =>
      x <= 100 ? x * 0.05 : x <= 200 ? 5 + (x - 100) * 0.15 : 20 + (x - 200) * 0.5;
    const m = accessRouteMetrics(
      [
        [0, 0],
        [300, 0]
      ],
      heightAt
    );
    expect(m.accessRouteLengthMeters).toBeCloseTo(300, 5);
    expect(m.cartMeters).toBeCloseTo(100, 5);
    expect(m.muleMeters).toBeCloseTo(100, 5);
    expect(m.stairMeters).toBeCloseTo(100, 5);
  });
});
