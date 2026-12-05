import { describe, expect, it } from "vitest";
import {
  abandonmentInertia,
  applyMedicalDoctrine,
  baseMedicalCareScales,
  nextAbandonment,
  practiceShare
} from "./medicalDoctrinePolicy";

describe("medicalDoctrinePolicy", () => {
  it("keeps the pre-doctrine care scales, with escalation equal to infection", () => {
    for (const care of [0, 37, 50, 100]) {
      const c = care / 100;
      const base = baseMedicalCareScales(care);
      expect(base).toEqual({
        recoveryScale: 0.7 + 0.6 * c,
        infectionScale: 1.25 - 0.5 * c,
        escalationScale: 1.25 - 0.5 * c
      });
      expect(applyMedicalDoctrine(base, undefined, "severe")).toBe(base);
      expect(applyMedicalDoctrine(base, { bloodletting: 0 }, "severe")).toBe(base);
    }
  });

  it("makes bloodletting slow recovery and speed worsening, more for the gravely ill, never infection", () => {
    const base = baseMedicalCareScales(50);
    const mild = applyMedicalDoctrine(base, { bloodletting: 1 }, "mild");
    const severe = applyMedicalDoctrine(base, { bloodletting: 1 }, "severe");
    expect(severe.recoveryScale).toBeLessThan(mild.recoveryScale);
    expect(mild.recoveryScale).toBeLessThan(base.recoveryScale);
    expect(severe.escalationScale).toBeGreaterThan(mild.escalationScale);
    expect(mild.escalationScale).toBeGreaterThan(base.escalationScale);
    expect(severe.infectionScale).toBe(base.infectionScale);
  });

  it("derives practice from adoption and abandonment, and abandonment never decreases", () => {
    expect(practiceShare(0.75, undefined)).toBe(0.75);
    expect(practiceShare(1, 0.4)).toBeCloseTo(0.6);
    expect(nextAbandonment(0.5, 0.05, 1, 0)).toBeCloseTo(0.55);
    expect(nextAbandonment(0.5, 0.05, 1, 1)).toBe(0.5);
    expect(nextAbandonment(0.98, 0.05, 100, 0)).toBe(1);
  });

  it("holds on longer in cultures indifferent to learning and in States with thick academic medicine", () => {
    expect(abandonmentInertia(0.2, 0)).toBeGreaterThan(abandonmentInertia(0.8, 0));
    expect(abandonmentInertia(0.5, 0.9)).toBeGreaterThan(abandonmentInertia(0.5, 0.1));
  });
});
