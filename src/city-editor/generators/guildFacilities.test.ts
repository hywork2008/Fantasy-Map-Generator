import { describe, expect, it } from "vitest";
import type { BurgSiteEconomy, SiteGuild } from "@/city-editor/types/contracts/burgSiteEconomy";
import { planGuildFacilities, wantsTannery } from "./guildFacilities";
import { sanitizeBurgSiteEconomy } from "./site/burgSiteEconomy";

function economy(guilds: SiteGuild[]): BurgSiteEconomy {
  return {
    version: 1,
    year: 1348,
    commerce: { rank: 0, marketCenter: false, merchantHouse: null, mint: false, caravanArrivalRank: 0 },
    guilds,
    storage: [],
    facilities: [],
    tradePartners: []
  };
}

const emptyChapter = (domain: SiteGuild["domain"], prestige = 0.2): SiteGuild => ({
  domain,
  status: "chapter",
  practitioners: 0,
  prestige,
  foundedYear: 1204
});

describe("planGuildFacilities", () => {
  it("builds a hall and yards for a chapter with no craftsmen", () => {
    const plan = planGuildFacilities(
      economy([emptyChapter("textiles", 0.9), emptyChapter("masonry"), emptyChapter("leather")]),
      "highMedieval"
    );
    const textiles = plan.find(facility => facility.domain === "textiles");
    expect(textiles).toMatchObject({
      hall: true,
      belfry: true,
      workshopWeight: 0,
      practitioners: 0,
      ancillary: ["bleachingField"]
    });
    expect(plan.find(facility => facility.domain === "masonry")?.ancillary).toEqual(["stoneYard", "limeKiln"]);
    expect(plan.find(facility => facility.domain === "leather")?.hall).toBe(true);
    expect(wantsTannery(economy([emptyChapter("leather")]), plan)).toBe(true);
  });

  it("keeps the legacy tannery only when no economy profile is attached", () => {
    expect(wantsTannery(undefined, [])).toBe(true);
    const plan = planGuildFacilities(economy([emptyChapter("textiles")]), "highMedieval");
    expect(wantsTannery(economy([emptyChapter("textiles")]), plan)).toBe(false);
  });

  it("gives an informal guild yards and a craftsman weight, but no hall", () => {
    const plan = planGuildFacilities(
      economy([{ domain: "woodworking", status: "informal", practitioners: 4, prestige: 0.4, foundedYear: null }]),
      "lateMedieval"
    );
    expect(plan[0]).toMatchObject({ hall: false, belfry: false, workshopWeight: 4, ancillary: ["timberYard"] });
  });

  it("holds the cloth hall until the high medieval, and printing until the age of exploration", () => {
    const early = planGuildFacilities(economy([emptyChapter("textiles", 1)]), "earlyMedieval");
    expect(early[0].hall).toBe(false);
    expect(early[0].ancillary).toEqual(["bleachingField"]);
    const printing = planGuildFacilities(economy([emptyChapter("printing")]), "lateMedieval");
    expect(printing[0].hall).toBe(false);
    expect(planGuildFacilities(economy([emptyChapter("printing")]), "ageOfExploration")[0].hall).toBe(true);
  });
});

describe("sanitizeBurgSiteEconomy", () => {
  it("keeps a zero-craftsman chapter and drops a guild with an unknown domain", () => {
    const cleaned = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1348,
      guilds: [
        emptyChapter("masonry"),
        { domain: "alchemy", status: "chapter", practitioners: 3, prestige: 1, foundedYear: 1300 }
      ]
    });
    expect(cleaned?.guilds).toEqual([emptyChapter("masonry")]);
    expect(cleaned?.commerce.merchantHouse).toBeNull();
  });

  it("rejects a profile that is not version 1", () => {
    expect(sanitizeBurgSiteEconomy({ version: 2, guilds: [] })).toBeNull();
  });

  it("keeps a trade partner and drops a partner with no town", () => {
    const cleaned = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1350,
      guilds: [],
      tradePartners: [
        { burgId: 4, name: "Tegrad", annualSlots: 12, mode: "sea", routeId: null, mainGoods: ["Grain"] },
        { burgId: 0, name: "Nowhere", annualSlots: 9, mode: "land", routeId: 1, mainGoods: [] }
      ]
    });
    expect(cleaned?.tradePartners).toEqual([
      { burgId: 4, name: "Tegrad", annualSlots: 12, mode: "sea", routeId: null, mainGoods: ["Grain"] }
    ]);
  });

  it("keeps a granary and drops a yard with an unknown form", () => {
    const cleaned = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1350,
      guilds: [],
      storage: [
        { form: "granary", areaM2: 120.4, mainGoods: ["Maize"], inflowAzimuthDeg: 12.2, waterborne: false },
        { form: "barn", areaM2: 40, mainGoods: [], inflowAzimuthDeg: null, waterborne: true }
      ]
    });
    expect(cleaned?.storage).toEqual([
      { form: "granary", areaM2: 120, mainGoods: ["Maize"], inflowAzimuthDeg: 12, waterborne: false }
    ]);
  });

  it("keeps a mill count and drops a count that is not a number", () => {
    const kept = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1350,
      guilds: [],
      mills: { wind: 1.2, water: 0 }
    });
    expect(kept?.mills).toEqual({ wind: 1, water: 0 });
    expect("horse" in kept!.mills!).toBe(false);
    const withHorse = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1350,
      guilds: [],
      mills: { wind: 0, water: 1, horse: 2.4 }
    });
    expect(withHorse?.mills).toEqual({ wind: 0, water: 1, horse: 2 });
    const badHorse = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1350,
      guilds: [],
      mills: { wind: 1, water: 1, horse: -3 }
    });
    expect(badHorse?.mills).toEqual({ wind: 1, water: 1 });
    expect("horse" in badHorse!.mills!).toBe(false);
    const dropped = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1350,
      guilds: [],
      mills: { wind: -1, water: 2 }
    });
    expect(dropped?.mills).toBeUndefined();
  });

  it("keeps the port warehouses and drops an unknown layout", () => {
    const portWarehouse = (layout: string) => ({
      capacitySlots: 2442.4,
      floorAreaM2: 1954,
      layout,
      rank: 1.2,
      queuedSlots: 310,
      mainGoods: ["Grain", "Salt", "Honey", "Wine"]
    });
    const kept = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1931,
      guilds: [],
      portWarehouse: portWarehouse("quayRow")
    });
    expect(kept?.portWarehouse).toEqual({
      capacitySlots: 2442,
      floorAreaM2: 1954,
      layout: "quayRow",
      rank: 1,
      queuedSlots: 310,
      mainGoods: ["Grain", "Salt", "Honey"]
    });
    const dropped = sanitizeBurgSiteEconomy({
      version: 1,
      year: 1931,
      guilds: [],
      portWarehouse: portWarehouse("silo")
    });
    expect(dropped?.portWarehouse).toBeUndefined();
  });
});
