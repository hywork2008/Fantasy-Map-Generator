import { describe, expect, it } from "vitest";
import {
  abandonmentInertia,
  apothecaryMercuryHealthDrag,
  applyMedicalDoctrine,
  baseMedicalCareScales,
  contactMobility,
  MERCURY_TOXICITY_DEATH_RISK_PER_YEAR,
  mercurialPatients,
  mercuryAvailability,
  mercuryToxicityDeathRisk,
  miasmaMunicipalTargetBonus,
  miasmaOutfallExportMultiplier,
  nextAbandonment,
  practiceShare,
  venerealDiseasePressure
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

  describe("great pox (§6.3)", () => {
    it("has no pressure in villages and grows with town size", () => {
      const at = (people: number) => venerealDiseasePressure({ people, port: false, contactMobility: 1 });
      expect(at(2000)).toBe(0);
      expect(at(10000)).toBeGreaterThan(0);
      expect(at(50000)).toBeGreaterThan(at(10000));
      expect(at(200000)).toBe(1);
    });

    it("keeps a floor in a great city of an era with little travel (§11.1)", () => {
      const city = { people: 100000, port: false };
      expect(venerealDiseasePressure({ ...city, contactMobility: 0 })).toBeCloseTo(0.25);
      expect(venerealDiseasePressure({ ...city, contactMobility: 1 })).toBe(1);
      expect(venerealDiseasePressure({ people: 20000, port: true, contactMobility: 0.5 })).toBeGreaterThan(
        venerealDiseasePressure({ people: 20000, port: false, contactMobility: 0.5 })
      );
    });

    it("mixes people more in later eras and at war", () => {
      expect(contactMobility(0, false)).toBe(0);
      expect(contactMobility(2, false)).toBeGreaterThan(contactMobility(1, false));
      expect(contactMobility(1, true)).toBeCloseTo(contactMobility(1, false) + 0.2);
      expect(contactMobility(99, true)).toBe(1);
    });

    it("limits mercury by the market only under Economy", () => {
      expect(mercuryAvailability({ economy: false, cinnabarAccess: 0, mercuryPlantInstallations: 0 })).toBe(1);
      expect(mercuryAvailability({ economy: true, cinnabarAccess: 0, mercuryPlantInstallations: 0 })).toBe(0);
      expect(mercuryAvailability({ economy: true, cinnabarAccess: 0.2, mercuryPlantInstallations: 0 })).toBeCloseTo(
        0.4
      );
      expect(mercuryAvailability({ economy: true, cinnabarAccess: 0, mercuryPlantInstallations: 1 })).toBe(1);
    });

    it("ramps the mercury poisoning risk over the years treated", () => {
      expect(mercuryToxicityDeathRisk(0)).toBe(0);
      expect(mercuryToxicityDeathRisk(2)).toBeLessThan(mercuryToxicityDeathRisk(4));
      expect(mercuryToxicityDeathRisk(30)).toBe(MERCURY_TOXICITY_DEATH_RISK_PER_YEAR);
    });
  });

  describe("miasma theory (§6.4)", () => {
    it("is exactly neutral without practice", () => {
      expect(miasmaMunicipalTargetBonus(undefined)).toBe(0);
      expect(miasmaOutfallExportMultiplier(undefined, true)).toBe(1);
      expect(miasmaOutfallExportMultiplier(1, false)).toBe(1);
    });

    it("raises the sanitation target and the river export with practice", () => {
      expect(miasmaMunicipalTargetBonus(1)).toBeGreaterThan(miasmaMunicipalTargetBonus(0.4));
      expect(miasmaOutfallExportMultiplier(1, true)).toBeGreaterThan(miasmaOutfallExportMultiplier(0.4, true));
    });
  });

  describe("mercurial therapy under Economy (§6.3 Phase 4)", () => {
    it("takes availability from the supplied share once there is a record", () => {
      const noStock = { economy: true, cinnabarAccess: 0, mercuryPlantInstallations: 0 };
      expect(mercuryAvailability({ ...noStock, supplyCoverage: 0.6 })).toBeCloseTo(0.6);
      expect(mercuryAvailability({ ...noStock, cinnabarAccess: 1, supplyCoverage: 0 })).toBe(0);
      expect(
        mercuryAvailability({ economy: false, cinnabarAccess: 0, mercuryPlantInstallations: 0, supplyCoverage: 0 })
      ).toBe(1);
    });

    it("treats a share of the town scaled by pressure and practice", () => {
      expect(mercurialPatients({ people: 100000, pressure: 1, practice: 1 })).toBeCloseTo(1000);
      expect(mercurialPatients({ people: 100000, pressure: 0.5, practice: 0.5 })).toBeCloseTo(250);
      expect(mercurialPatients({ people: 100000, pressure: 1, practice: 0 })).toBe(0);
    });

    it("drags an apothecary's health only where mercury is in use", () => {
      expect(apothecaryMercuryHealthDrag(undefined)).toBe(0);
      expect(apothecaryMercuryHealthDrag(1)).toBeGreaterThan(apothecaryMercuryHealthDrag(0.2));
    });
  });
});
