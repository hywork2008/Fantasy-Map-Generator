import { describe, expect, it } from "vitest";
import {
  BLACKLISTED_CITY_LAYOUTS,
  defaultGenerationSettings,
  resolveEffectiveLayout
} from "@/city-editor/generators/generation/settings";
import { vectorWallChoice } from "./wallShape";

describe("blacklisted town layouts (classic, bram, circulade)", () => {
  it("resolves auto and blacklisted layouts to organic in both mesh-first and meshless CE", () => {
    expect(BLACKLISTED_CITY_LAYOUTS).toEqual(["classic", "bram", "circulade"]);
    for (const layout of ["auto", "organic", "classic", "bram", "circulade"] as const) {
      expect(resolveEffectiveLayout(layout, 600, "s0")).toBe("organic");
      expect(resolveEffectiveLayout(layout, 1200, "s0")).toBe("organic");
    }

    const autoSettings = { ...defaultGenerationSettings(), layout: "auto" as const };
    expect(vectorWallChoice(autoSettings, "s", "lateMedieval", 1200).layout).toBeUndefined();
    const small = Array.from(
      { length: 12 },
      (_, i) => vectorWallChoice(autoSettings, `s${i}`, "lateMedieval", 600).layout
    );
    expect(new Set(small)).toEqual(new Set([undefined]));

    for (const layout of BLACKLISTED_CITY_LAYOUTS) {
      const settings = { ...defaultGenerationSettings(), layout };
      expect(vectorWallChoice(settings, "q0", "lateMedieval", 1200).layout).toBeUndefined();
      expect(vectorWallChoice(settings, "q0", "lateMedieval", 600).layout).toBeUndefined();
    }
  });
});
