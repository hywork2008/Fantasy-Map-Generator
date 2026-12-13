import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { evaluateFortTerrainMetrics, sampleTerrainFieldMetrics } from "./fortTerrainMetrics";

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
    expect(m.totalReliefMeters).toBeGreaterThan(20);
    expect(m.castlePresent).toBe(true);
    expect(doc.environment?.relief?.parts.some(p => p.kind === "lattice" && p.columns >= 65)).toBe(true);
  });
});
