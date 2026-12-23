import { describe, expect, it } from "vitest";
import { equip } from "./equipment";
import { evaluateHabitat } from "./evaluate";
import { DEFAULT_HABITAT_SETTINGS, generateHabitat } from "./generate";
import { habitatRequirements } from "./requirements";
import { HABITAT_GRADES, type HabitatGrade, type HabitatPlan } from "./types";
import { BIOSPHERE2_OXYGEN_DEFICIT_KG_PER_DAY } from "./values";

const generate = (grade: HabitatGrade, seed: string, occupants = 8, missionDays = 730) =>
  generateHabitat({ ...DEFAULT_HABITAT_SETTINGS, grade, seed, occupants, missionDays });

describe("closed habitat requirements", () => {
  it("closes oxygen with the area that closes food, once crop waste is oxidized", () => {
    // Two independent BVAD tables (people, crops) have to agree.
    const need = habitatRequirements({ ...DEFAULT_HABITAT_SETTINGS, occupants: 1 });
    expect(need.cropOxygenShare).toBeGreaterThan(0.95);
    expect(need.cropOxygenShare).toBeLessThan(1.05);
    expect(need.ledCropArea).toBeGreaterThan(50);
    expect(need.ledCropArea).toBeLessThan(70);
  });
  it("shows Biosphere 2 short of field area, and losing far more oxygen than its crew breathed", () => {
    const need = habitatRequirements({ ...DEFAULT_HABITAT_SETTINGS, occupants: 8 });
    expect(need.sunlitCropArea).toBeGreaterThan(2000 * 1.3);
    expect(BIOSPHERE2_OXYGEN_DEFICIT_KG_PER_DAY).toBeGreaterThan(need.oxygenKg * 3);
  });
});

describe("closed habitat generation", () => {
  it("repeats for a seed and varies technologies between seeds", () => {
    expect(generate("biosphere", "x")).toEqual(generate("biosphere", "x"));
    const ids = new Set(
      Array.from({ length: 30 }, (_, i) => generate("biosphere", `v${i}`).equipment.map(item => item.id)).flat()
    );
    for (const id of [
      "led-farm",
      "sunlit-greenhouse",
      "amine-scrubber",
      "zeolite-scrubber",
      "composter",
      "wet-oxidation"
    ])
      expect(ids.has(id as never), id).toBe(true);
  });
  it("keeps every full biosphere alive for its mission while sealed", () => {
    for (let i = 0; i < 200; i++) {
      const plan = generate("biosphere", `b${i}`, 1 + ((i * 7) % 300), 30 + ((i * 97) % 7000));
      const result = evaluateHabitat(plan, "sealed");
      expect(result.meetsMission, JSON.stringify(plan.settings)).toBe(true);
      expect(result.materialClosure).toBeGreaterThan(0.95);
    }
  });
  it("closes fewer loops at each lower grade", () => {
    const mean = (grade: HabitatGrade) =>
      Array.from({ length: 40 }, (_, i) => evaluateHabitat(generate(grade, `m${i}`), "sealed").materialClosure).reduce(
        (sum, value) => sum + value / 40,
        0
      );
    const closures = HABITAT_GRADES.map(mean);
    expect(closures).toEqual([...closures].sort((a, b) => a - b));
    expect(closures[0]).toBeLessThan(0.1);
  });
  it("rejects values outside the limits", () => {
    expect(() => generate("biosphere", "x", 0)).toThrow("occupants");
    expect(() => generate("biosphere", "x", 2.5)).toThrow("occupants");
    expect(() => generate("biosphere", "x", 8, Number.NaN)).toThrow("missionDays");
  });
});

describe("closed habitat evaluation", () => {
  it("finds air and power, not food, as the limits of a stocked bunker", () => {
    // Published figures of a converted missile silo; its 150 kW load is an assumption.
    const plan: HabitatPlan = {
      version: 1,
      settings: { ...DEFAULT_HABITAT_SETTINGS, grade: "stockpile", occupants: 75, missionDays: 1825 },
      equipment: [
        ...equip("filtered-intake", 75 * 21),
        ...equip("dry-food-store", 75 * 1825),
        ...equip("water-tank", 283900),
        ...equip("well", 20000),
        ...equip("diesel-generator", 150),
        ...equip("fuel-tank", (150 * 24 * 182.5) / 3.3),
        ...equip("battery-bank", 150 * 24),
        ...equip("ground-heat-loop", 170)
      ],
      floorAreaSquareMeters: 5017,
      airVolumeCubicMeters: 5017 * 2.7,
      powerKilowatts: 150
    };
    const sealed = evaluateHabitat(plan, "sealed");
    const days = (name: string) => sealed.balances.find(item => item.resource === name)!.enduranceDays!;
    expect(days("carbonDioxide")).toBeLessThan(3);
    expect(days("oxygen")).toBeLessThan(7);
    expect(days("food")).toBeGreaterThan(1800);
    const supported = evaluateHabitat(plan, "supported");
    expect(supported.bottleneck).toBe("energy");
    expect(supported.meetsMission).toBe(false);
  });
});
