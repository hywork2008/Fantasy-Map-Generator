import { describe, expect, it } from "vitest";
import {
  getAnnualShipbuildingMaterialDemand,
  getHighestUnlockedShipClass,
  getMaterialsForWork,
  getShipClass,
  SHIP_CLASSES
} from "./shipClasses";

describe("shipClasses", () => {
  it("unlocks sloop by default (0 tech points)", () => {
    expect(getHighestUnlockedShipClass(0).id).toBe("sloop");
  });

  it("stays on the current tier just below the next threshold", () => {
    expect(getHighestUnlockedShipClass(49).id).toBe("sloop");
  });

  it("unlocks caravel exactly at its tech threshold", () => {
    expect(getHighestUnlockedShipClass(50).id).toBe("caravel");
  });

  it("unlocks galleon once tech points clear the threshold", () => {
    expect(getHighestUnlockedShipClass(150).id).toBe("galleon");
  });

  it("never exceeds the highest defined merchant tier (warships are never a shipyard's next tier)", () => {
    const merchant = SHIP_CLASSES.filter(shipClass => shipClass.role !== "warship");
    expect(getHighestUnlockedShipClass(1_000_000).id).toBe(merchant[merchant.length - 1].id);
  });

  it("caps unlocks by technology-graph ship tier even when tech points are high", () => {
    expect(getHighestUnlockedShipClass(200, 0).id).toBe("sloop");
    expect(getHighestUnlockedShipClass(200, 1).id).toBe("caravel");
    expect(getHighestUnlockedShipClass(200, 2).id).toBe("galleon");
  });

  it("getShipClass returns undefined for an unknown id", () => {
    expect(getShipClass("dreadnought")).toBeUndefined();
  });

  it("draws a whole hull's bill of materials over her build points", () => {
    expect(getMaterialsForWork(SHIP_CLASSES[0], 10)).toEqual({ Wood: 12, Nails: 11, Sails: 1, Ropes: 1.7, Tar: 1 });
    expect(getMaterialsForWork(SHIP_CLASSES[2], 60)).toEqual({ Wood: 120, Nails: 110, Sails: 10, Ropes: 17, Tar: 10 });
  });

  it("scales a sailing hull's materials with her deadweight, not her build points", () => {
    const [sloop, caravel, galleon] = SHIP_CLASSES;
    for (const shipClass of [caravel, galleon]) {
      const tonnes = shipClass.deadweightKg / sloop.deadweightKg;
      expect(shipClass.materials.Wood).toBeCloseTo(sloop.materials.Wood * tonnes);
      expect(shipClass.materials.Nails).toBeCloseTo(sloop.materials.Nails * tonnes);
    }
    expect(getMaterialsForWork(caravel, 12.5).Wood).toBeCloseTo(12);
  });

  it("does not request negative work", () => {
    expect(getMaterialsForWork(SHIP_CLASSES[0], -5)).toEqual({ Wood: 0, Nails: 0, Sails: 0, Ropes: 0, Tar: 0 });
  });

  it("derives one shipyard's annual material forecast from its build rate", () => {
    const annual = getAnnualShipbuildingMaterialDemand(SHIP_CLASSES[0]);
    expect(annual.Wood).toBeCloseTo(36);
    expect(annual.Nails).toBeCloseTo(33);
    expect(annual.Sails).toBeCloseTo(3);
  });
});
