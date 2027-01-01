import { describe, expect, it, vi } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import {
  VECTOR_STANDALONE_DEFAULTS,
  vectorHandoffSettings,
  vectorStandaloneDefaults,
  vectorStandaloneSettings
} from "./handoffSettings";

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

  it("opens a burg of a Japanese culture on Japanese plots by its group, size, castle and period", () => {
    const japanese = (
      group: string,
      population: number,
      {
        walls = false,
        citadel = false,
        temple = false,
        historicalPeriod = "ageOfExploration",
        tradition = "japanese"
      } = {}
    ) =>
      vectorHandoffSettings({
        burg: { group, population, walls, citadel, temple },
        historicalPeriod,
        civilization: { tradition }
      } as unknown as BurgSiteDescriptor).plotFabric;
    for (const group of ["capital", "city"]) {
      expect(japanese(group, 12000, { walls: true, citadel: true })).toBe("jp-castle-town");
      expect(japanese(group, 12000)).toBe("jp-castle-town");
      // Kyoto and Sakai: a bank and moat, and no castle.
      expect(japanese(group, 12000, { walls: true, temple: true })).toBe("jp-enclosed-town");
      expect(japanese(group, 12000, { historicalPeriod: "maritimeEra" })).toBe("jp-strip-town");
    }
    expect(japanese("town", 3000)).toBe("jp-strip-town");
    expect(japanese("town", 900)).toBe("jp-road-town");
    expect(japanese("town", 900, { historicalPeriod: "maritimeEra" })).toBe("jp-road-town");
    expect(japanese("town", 3000, { walls: true, temple: true })).toBe("jp-temple-town");
    expect(japanese("town", 3000, { walls: true })).toBe("jp-enclosed-town");
    expect(japanese("town", 3000, { citadel: true })).toBe("jp-castle-town");
    // A castle keeps its town of the lord's men in the Edo period too.
    expect(japanese("city", 12000, { citadel: true, historicalPeriod: "maritimeEra" })).toBe("jp-castle-town");
    expect(japanese("village", 1000)).toBe("jp-clustered-village");
    expect(japanese("village", 1000, { walls: true })).toBe("jp-moated-village");
    // Too many people for a village's plan: a town.
    expect(japanese("village", 1500, { walls: true })).toBe("jp-enclosed-town");
    expect(japanese("hamlet", 60, { walls: true })).toBe("jp-clustered-village");
    // A compound lays no plots, and a city beyond the Japanese towns' limit has none that hold it.
    expect(japanese("fort", 400, { citadel: true })).toBe("compact-medium");
    expect(japanese("capital", 15001)).toBe("compact-medium");
    expect(japanese("capital", 12000, { tradition: "sinitic" })).toBe("compact-medium");
  });
});

describe("the settings a standalone city opens the meshless editor with", () => {
  it("takes the defaults it is given, and leaves the settings it was given alone", () => {
    const settings = defaultGenerationSettings(),
      opened = vectorStandaloneSettings(settings, undefined, {
        plotFabric: "burgage",
        historicalPeriod: "highMedieval",
        wallShape: "square",
        settlementGroup: "town",
        targetPopulation: 3210,
        citadel: true
      });
    expect(opened).toMatchObject({
      plotFabric: "burgage",
      historicalPeriod: "highMedieval",
      wallShape: "square",
      settlementGroup: "town",
      population: { targetPopulation: 3210 }
    });
    expect(opened.config?.features.citadel).toBe(true);
    expect(opened.config?.features.walls).toBe(settings.config.features.walls);
    expect(settings.config.features.citadel).toBe(false);
    expect(settings.population).toBeUndefined();
  });

  it("reads the defaults from the env variables, and keeps the code's for unset and unusable values", () => {
    expect(
      vectorStandaloneDefaults({
        VITE_CE_PLOT_FABRIC: "burgage-dense",
        VITE_CE_HISTORICAL_PERIOD: "earlyMedieval",
        VITE_CE_WALL_SHAPE: "auto",
        VITE_CE_SETTLEMENT_GROUP: "fort",
        VITE_CE_POPULATION: "812",
        VITE_CE_CITADEL: "false"
      })
    ).toEqual({
      plotFabric: "burgage-dense",
      historicalPeriod: "earlyMedieval",
      wallShape: "auto",
      settlementGroup: "fort",
      targetPopulation: 812,
      citadel: false
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(vectorStandaloneDefaults({ VITE_CE_WALL_SHAPE: "" })).toEqual(VECTOR_STANDALONE_DEFAULTS);
    expect(warn).not.toHaveBeenCalled();
    expect(
      vectorStandaloneDefaults({ VITE_CE_SETTLEMENT_GROUP: "castle", VITE_CE_POPULATION: "0", VITE_CE_CITADEL: "yes" })
    ).toEqual(VECTOR_STANDALONE_DEFAULTS);
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });

  it("opens a Japanese pattern with a castle only where such a place had one", () => {
    const citadel = (fabric: string, more = {}) =>
      vectorStandaloneDefaults({ VITE_CE_PLOT_REGION: "japan", VITE_CE_PLOT_FABRIC: fabric, ...more }).citadel;
    expect(vectorStandaloneDefaults({}).citadel).toBe(true);
    for (const fabric of ["jp-castle-town", "jp-strip-town"]) expect(citadel(fabric), fabric).toBe(true);
    for (const fabric of ["jp-clustered-village", "jp-moated-village", "jp-road-town", "jp-temple-town"])
      expect(citadel(fabric), fabric).toBe(false);
    expect(citadel("jp-temple-town", { VITE_CE_CITADEL: "true" })).toBe(true);
  });

  it("reads the plot culture area from VITE_CE_PLOT_REGION and scopes VITE_CE_PLOT_FABRIC to it", () => {
    expect(vectorStandaloneDefaults({ VITE_CE_PLOT_REGION: "japan" }).plotFabric).toBe("jp-strip-town");
    expect(
      vectorStandaloneDefaults({ VITE_CE_PLOT_REGION: "japan", VITE_CE_PLOT_FABRIC: "jp-castle-town" }).plotFabric
    ).toBe("jp-castle-town");
    expect(vectorStandaloneDefaults({ VITE_CE_PLOT_FABRIC: "jp-castle-town" }).plotFabric).toBe("jp-castle-town");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // A plot pattern from another culture area is ignored in favour of VITE_CE_PLOT_REGION's default.
    expect(
      vectorStandaloneDefaults({ VITE_CE_PLOT_REGION: "japan", VITE_CE_PLOT_FABRIC: "compact-medium-v2" }).plotFabric
    ).toBe("jp-strip-town");
    expect(warn).toHaveBeenCalledTimes(1);
    // An unknown culture area warns and leaves VITE_CE_PLOT_FABRIC to resolve across all patterns.
    expect(
      vectorStandaloneDefaults({ VITE_CE_PLOT_REGION: "mars", VITE_CE_PLOT_FABRIC: "jp-castle-town" }).plotFabric
    ).toBe("jp-castle-town");
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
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
