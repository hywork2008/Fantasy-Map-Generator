import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { vectorHandoffSettings, vectorStandaloneSettings } from "./handoffSettings";

const burg = (group: string, population: number, walls: boolean) =>
  ({ burg: { group, population, walls } }) as unknown as BurgSiteDescriptor;

describe("the settings an FMG city opens the meshless editor with (P9k-1)", () => {
  it("chooses the plot pattern by the burg's group, wall and size, and a round wall", () => {
    for (const group of ["capital", "city", "town"])
      expect(vectorHandoffSettings(burg(group, 12000, true))).toEqual({
        plotFabric: "compact-medium",
        wallShape: "round"
      });
    expect(vectorHandoffSettings(burg("village", 800, true)).plotFabric).toBe("burgage-village");
    expect(vectorHandoffSettings(burg("village", 1500, true)).plotFabric).toBe("burgage");
    expect(vectorHandoffSettings(burg("village", 1500, false)).plotFabric).toBe("burgage-village");
    expect(vectorHandoffSettings(burg("hamlet", 60, false)).plotFabric).toBe("burgage-village");
    // A fort is the castle overhaul's fort town (C2), on compact plots, walled or not.
    for (const walls of [false, true])
      expect(vectorHandoffSettings(burg("fort", 400, walls)).plotFabric).toBe("compact-medium");
    // A monastery, caravanserai or trading post is the compound engine's (burg-group plan G3, G4): its plot pattern
    // only shows in the panels.
    for (const group of ["monastery", "caravanserai", "trading_post"])
      for (const walls of [false, true])
        expect(vectorHandoffSettings(burg(group, 400, walls)).plotFabric).toBe("compact-medium");
    // A roadside village too large for its plan opens as a town.
    expect(vectorHandoffSettings(burg("village", 2500, false)).plotFabric).toBe("compact-medium");
  });

  it("opens a walled village above 1,000 people on dense burgage plots when asked", () => {
    const dense = { walledVillagePlots: "burgage-dense" } as const;
    expect(vectorHandoffSettings(burg("village", 1500, true), dense).plotFabric).toBe("burgage-dense");
    expect(vectorHandoffSettings(burg("village", 1500, true), { walledVillagePlots: "burgage" }).plotFabric).toBe(
      "burgage"
    );
    // Other walled burgs and open villages keep their plots.
    expect(vectorHandoffSettings(burg("village", 800, true), dense).plotFabric).toBe("burgage-village");
    expect(vectorHandoffSettings(burg("trading_post", 400, true), dense).plotFabric).toBe("compact-medium");
    expect(vectorHandoffSettings(burg("town", 3000, true), dense).plotFabric).toBe("compact-medium");
  });
});

describe("the settings a standalone city opens the meshless editor with", () => {
  it("takes compact medium blocks v2, the late medieval period, a citadel, an organic wall, fort group and 800 population", () => {
    const settings = defaultGenerationSettings(),
      opened = vectorStandaloneSettings(settings);
    expect(opened).toMatchObject({
      plotFabric: "compact-medium-v2",
      historicalPeriod: "lateMedieval",
      wallShape: "organic",
      settlementGroup: "fort",
      population: { targetPopulation: 800 }
    });
    expect(opened.config?.features.citadel).toBe(true);
    // The other features are kept, and the settings it was given are left alone.
    expect(opened.config?.features.walls).toBe(settings.config.features.walls);
    expect(settings.config.features.citadel).toBe(false);
    expect(settings.population).toBeUndefined();
  });

  it("keeps the meshless settings the user had before switching to the mesh editor and back", () => {
    const previous = {
      ...defaultGenerationSettings(),
      plotFabric: "compact" as const,
      wallShape: "round" as const,
      settlementGroup: "town" as const,
      population: defaultPopulationSettings(2500)
    };
    const opened = vectorStandaloneSettings(defaultGenerationSettings(), previous);
    expect(opened).toMatchObject({
      plotFabric: "compact",
      wallShape: "round",
      historicalPeriod: undefined,
      settlementGroup: "town",
      population: { targetPopulation: 2500 }
    });
    expect(opened.config?.features.citadel).toBe(false);
  });
});
