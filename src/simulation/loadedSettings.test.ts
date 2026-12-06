// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeAndValidateWorldArchive } from "@/runtime/worldArchive";
import { checkLoadedSettings } from "./loadedSettings";

const FIXTURES = ["sim-golden.fmg", "master-character-opening.fmg"];

function readFixture(name: string) {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures", name));
  return decodeAndValidateWorldArchive({ blob: new Blob([bytes]), header: bytes.subarray(0, 4) });
}

describe("checkLoadedSettings", () => {
  it.each(FIXTURES)("leaves every value of %s as saved", async name => {
    const { document } = await readFixture(name);
    expect(checkLoadedSettings(document)).toEqual([]);
  });

  it("replaces broken values with defaults and leaves absent and unknown keys alone", () => {
    const options: Record<string, unknown> = {
      year: "1450",
      historicalPeriod: "bronzeAge",
      maxWarDisparityRatio: -2,
      fireSpiritsEnabled: "yes",
      initialPolityRealmSize: 99,
      winds: [1, 2, 3],
      axialTilt: Number.NaN,
      culturesSet: "european",
      loadRepairs: { routes: 1 }
    };
    const world = { options, distanceScale: 0 };
    const simulation = {
      worldSettings: { "fmg-money-supply": "on", "fmg-caravan-raids": 3 } as Record<string, string>
    };

    const repaired = checkLoadedSettings({ world, simulation }).map(repair => repair.key);

    expect(options).toEqual({
      year: 1450,
      historicalPeriod: "ageOfExploration",
      maxWarDisparityRatio: 8,
      fireSpiritsEnabled: true,
      initialPolityRealmSize: 30,
      winds: [225, 45, 225, 315, 135, 315],
      axialTilt: 23.5,
      culturesSet: "european",
      loadRepairs: { routes: 1 }
    });
    expect(world.distanceScale).toBe(3);
    expect(simulation.worldSettings).toEqual({ "fmg-money-supply": "on" });
    expect(repaired).toEqual([
      "options.year",
      "options.historicalPeriod",
      "options.initialPolityRealmSize",
      "options.maxWarDisparityRatio",
      "distanceScale",
      "options.fireSpiritsEnabled",
      "options.winds",
      "options.axialTilt",
      "worldSettings.fmg-caravan-raids"
    ]);
    expect("gremlinsEnabled" in options).toBe(false);
  });
});
