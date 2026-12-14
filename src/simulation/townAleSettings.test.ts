import { afterEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { getBlendedTownAleLiters, setTownAlePoorLiters, setTownAleTaxedShare } from "./townAleSettings";

afterEach(() => {
  delete simulationContext.worldSettings;
  localStorage.clear();
});

describe("getBlendedTownAleLiters", () => {
  it("mixes the taxed households' full ale with the poor's litres", () => {
    simulationContext.worldSettings = {};
    expect(getBlendedTownAleLiters(300)).toBe(0.4 * 300 + 0.6 * 60);
    setTownAlePoorLiters(48);
    setTownAleTaxedShare(0.5);
    expect(getBlendedTownAleLiters(300)).toBe(174);
  });

  it("gives every townsman the full ale at a share of 1", () => {
    simulationContext.worldSettings = {};
    setTownAleTaxedShare(1);
    expect(getBlendedTownAleLiters(300)).toBe(300);
  });
});
