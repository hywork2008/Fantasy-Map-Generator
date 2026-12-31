import { describe, expect, it } from "vitest";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { vectorCastleChoice, vectorFortChoice } from "./castleChoice";
import { resolveVectorSettlementGroup, vectorSettlementGroupOf, vectorSettlementWallLess } from "./settlementGroup";
import { vectorWallChoice, vectorWallSettings } from "./wallShape";

type Burg = BurgSiteDescriptor["burg"];
const fmg = (burg: Partial<Burg>, tags?: string[], settlementGroup?: GenerationSettings["settlementGroup"]) =>
  resolveVectorSettlementGroup({
    settlementGroup,
    config: { features: { walls: true, plaza: true, temple: true, citadel: false, port: false, shanty: true } },
    descriptor: {
      burg: {
        group: "custom",
        population: 3000,
        capital: false,
        citadel: false,
        walls: false,
        plaza: false,
        port: false,
        temple: false,
        ...burg
      },
      ...(tags ? { biome: { id: 1, name: "b", color: "#000", tags } } : {})
    } as unknown as BurgSiteDescriptor
  } as GenerationSettings);
const standalone = (
  population: number | undefined,
  features: Partial<GenerationSettings["config"]["features"]>,
  extra: Partial<GenerationSettings> = {}
) =>
  resolveVectorSettlementGroup({
    config: {
      features: { walls: true, plaza: true, temple: true, citadel: false, port: false, shanty: true, ...features }
    },
    ...(population === undefined ? {} : { population: { targetPopulation: population } }),
    ...extra
  } as GenerationSettings);

const settingsOf = (burg: Partial<Burg>): GenerationSettings =>
  ({
    config: {
      features: { walls: true, plaza: true, temple: true, citadel: false, port: false, shanty: true },
      wall: {}
    },
    population: { targetPopulation: burg.population ?? 1000 },
    descriptor: {
      burg: { capital: false, citadel: false, walls: false, plaza: false, port: false, temple: false, ...burg }
    }
  }) as unknown as GenerationSettings;

describe("settlement group resolution (docs/plan/ce-meshless-burg-group-generation.md §4.2)", () => {
  it("takes an FMG burg's own group, unless another is chosen", () => {
    for (const group of [
      "capital",
      "city",
      "town",
      "fort",
      "monastery",
      "caravanserai",
      "trading_post",
      "village",
      "hamlet"
    ] as const)
      expect(fmg({ group })).toBe(group);
    expect(fmg({ group: "fort" }, undefined, "monastery")).toBe("monastery");
    expect(fmg({ group: "fort" }, undefined, "auto")).toBe("fort");
  });

  it("reads a custom group from the burg's flags, people and biome", () => {
    expect(fmg({ capital: true, population: 50 })).toBe("capital");
    expect(fmg({ citadel: true, population: 1500 })).toBe("fort");
    expect(fmg({ citadel: true, population: 1501 })).toBe("village");
    expect(fmg({ temple: true, population: 900 })).toBe("monastery");
    expect(fmg({ plaza: true, population: 700 }, ["desert"])).toBe("caravanserai");
    expect(fmg({ plaza: true, port: true, population: 700 }, ["desert"])).toBe("village");
    expect(fmg({ plaza: true, population: 700 }, ["forest"])).toBe("trading_post");
    // An old descriptor without biome tags skips the caravanserai and trading post.
    expect(fmg({ plaza: true, population: 700 })).toBe("village");
    expect(fmg({ population: 5000, walls: true })).toBe("city");
    expect(fmg({ population: 100 })).toBe("hamlet");
    expect(fmg({ population: 100, plaza: true })).toBe("village");
    expect(fmg({ population: 2000, walls: true })).toBe("town");
    expect(fmg({ population: 3000 })).toBe("town");
  });

  it("resolves a standalone town as before: a fort, a roadside village, an open small place, a city or a town", () => {
    expect(standalone(800, { citadel: true, walls: false })).toBe("fort");
    expect(standalone(5000, {}, { mode: "fort" })).toBe("fort");
    expect(standalone(800, { citadel: true, walls: false }, { plotFabric: "burgage-village" })).toBe("village");
    expect(standalone(100, {}, { plotFabric: "burgage-village" })).toBe("hamlet");
    expect(standalone(100, { walls: false })).toBe("hamlet");
    expect(standalone(2000, { walls: false })).toBe("village");
    expect(standalone(2000, { walls: false, citadel: true })).toBe("town");
    expect(standalone(5000, {})).toBe("city");
    expect(standalone(4999, {})).toBe("town");
    expect(standalone(undefined, {})).toBe("town");
    expect(standalone(800, { citadel: true, walls: false }, { settlementGroup: "trading_post" })).toBe("trading_post");
  });

  it("reads an old fort's settings as a fort and checks a group's wall", () => {
    expect(vectorSettlementGroupOf({ settlement: "fort" })).toBe("fort");
    expect(vectorSettlementGroupOf({ settlementGroup: "hamlet" })).toBe("hamlet");
    expect(vectorSettlementGroupOf(undefined)).toBeUndefined();
    const castle = { position: "auto", size: "auto" } as const;
    expect(vectorWallSettings({ wall: "none", settlementGroup: "fort", settlement: "fort", castle })).toBe(true);
    expect(vectorWallSettings({ wall: "none", settlementGroup: "fort", castle })).toBe(false);
    expect(vectorWallSettings({ wall: "none", settlementGroup: "monastery" })).toBe(true);
    expect(vectorWallSettings({ wall: "round", settlementGroup: "trading_post" })).toBe(false);
    expect(vectorWallSettings({ wall: "round", settlementGroup: "city" })).toBe(true);
    expect(vectorWallSettings({ wall: "none", settlementGroup: "town", settlement: "fort", castle })).toBe(false);
    expect(vectorWallSettings({ wall: "none", settlementGroup: "castle" as never })).toBe(false);
  });

  it("makes a fort of the fort chosen, never of another group, and unwalls a group without a wall", () => {
    const fortBurg = { group: "fort", citadel: true, walls: false, population: 400 };
    // An FMG fort read as a town is no fort; a town chosen as a fort is one, its castle whatever its citadel flag.
    expect(vectorFortChoice({ ...settingsOf(fortBurg), settlementGroup: "town" })).toBe(false);
    expect(vectorFortChoice(settingsOf(fortBurg))).toBe(true);
    const town = settingsOf({ group: "town", citadel: false, walls: true, population: 3000 });
    expect(vectorFortChoice({ ...town, settlementGroup: "fort" })).toBe(true);
    expect(vectorCastleChoice({ ...town, settlementGroup: "fort" })).toBeDefined();
    expect(vectorCastleChoice(town)).toBeUndefined();
    expect(vectorSettlementWallLess(town)).toBe(false);
    for (const group of ["fort", "monastery", "caravanserai", "trading_post", "hamlet"] as const)
      expect(vectorSettlementWallLess({ ...town, settlementGroup: group })).toBe(true);
    expect(vectorSettlementWallLess({ ...town, settlementGroup: "village" })).toBe(false);
    expect(vectorSettlementWallLess({ ...town, plotFabric: "burgage-village" })).toBe(true);
    // A walled FMG caravanserai is the compound engine's too, its han its only wall (G4).
    expect(vectorSettlementWallLess(settingsOf({ group: "caravanserai", walls: true, population: 600 }))).toBe(true);
    const wall = vectorWallChoice({ ...town, settlementGroup: "monastery" }, "s", "lateMedieval");
    expect(wall.wall).toBe("none");
    expect(vectorWallChoice(town, "s", "lateMedieval").wall).not.toBe("none");
    expect(vectorWallChoice({ ...town, settlementGroup: "fort" }, "s", "lateMedieval").settlement).toBe("fort");
  });

  it("gives no wall to a Japanese settlement, whatever its plots or its burg's wall", () => {
    const features = { walls: true, plaza: true, temple: true, citadel: true, port: false, shanty: true },
      town = (extra: object) =>
        ({
          settlementGroup: "city",
          config: { features },
          population: { targetPopulation: 5000 },
          ...extra
        }) as unknown as GenerationSettings,
      burg = (tradition: string) => ({
        descriptor: { burg: { group: "city", walls: true }, civilization: { tradition } }
      });
    expect(vectorSettlementWallLess(town({ plotFabric: "jp-castle-town" }))).toBe(true);
    expect(vectorSettlementWallLess(town({ plotFabric: "compact-medium", ...burg("japanese") }))).toBe(true);
    expect(vectorSettlementWallLess(town({ plotFabric: "compact-medium", ...burg("sinitic") }))).toBe(false);
  });
});
