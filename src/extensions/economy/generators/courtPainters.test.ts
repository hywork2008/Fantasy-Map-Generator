import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Character } from "@/extensions/characters/characterTypes";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { collectPurchase, peekArtCollections, settleCollectionHeirs } from "./artCollections";
import { getWorkResaleFactor, sellStateCollection } from "./collectionSales";
import { settleCourtPainters } from "./courtPainters";
import { Goods } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import type { Market } from "./marketTypes";
import { getWorksOf, peekNamedArtworks } from "./namedArtworks";

const people: Character[] = [];
vi.mock("@/extensions/characters/charactersContext", async original => ({
  ...(await original<object>()),
  hasCharactersContext: () => true,
  getSimulationCharacters: () => people
}));
vi.mock("@/extensions/nobility/nobilityContext", () => ({ getHoldingsLedger: () => [], getRulerId: () => 1 }));

const ARTWORKS = 2;
const pictures = {
  i: ARTWORKS,
  name: "Artworks",
  tags: [],
  value: 32,
  unit: "piece",
  icon: "",
  color: ""
} as unknown as Good;

describe("court painters (docs/plan/art-collections.md §5)", () => {
  let market: Market;
  let state: State;
  const simulationContext = { extensions: {} as Record<string, unknown>, currentYear: 1300 };
  const seats = () => (simulationContext.extensions.economy as { courtPainters?: { states: number[] } }).courtPainters;

  beforeEach(() => {
    simulationContext.extensions = {};
    simulationContext.currentYear = 1300;
    state = { i: 1, form: "Monarchy", capital: 1, treasury: 1000 } as unknown as State;
    worldContext.pack = {
      burgs: [undefined, { i: 1, market: 1, state: 1 }],
      states: [{ i: 0 }, state]
    } as unknown as PackedGraph;
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    setGoods([pictures]);
    Goods.sync();
    market = { i: 1, goods: { [ARTWORKS]: { stock: 0, price: 30 } }, marketTreasury: { balance: 1e4 } } as never;
    setMarkets([market]);
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, courtPainterPay: 120 });
    const role = { source: "economy", kind: "courtPainter", entityType: "state", entityId: 1, label: "Court Painter" };
    people.push(
      {
        i: 1,
        name: "Patron",
        age: 40,
        state: 1,
        location: 1,
        wealth: 0,
        family: {},
        skills: { artistry: 80 }
      } as never,
      { i: 2, name: "Master", age: 50, state: 1, location: 1, wealth: 0, family: {}, roles: [role] } as never
    );
  });

  afterEach(() => {
    people.length = 0;
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    clearEconomyContext();
  });

  const months = (count: number) => {
    for (let month = 0; month < count; month++) settleCourtPainters();
  };

  it("pays the painter from the treasury and brings the crown a picture each time the pay reaches its price", () => {
    months(3);
    expect(people[1].wealth).toBe(30);
    expect(state.treasury).toBe(970);
    expect(peekNamedArtworks()).toMatchObject([{ painterName: "Master", year: 1300, owners: [{ key: "state:1" }] }]);
    expect(peekArtCollections()["state:1"].pieces[ARTWORKS]).toEqual({ units: 1, paid: 30 });
    months(3);
    expect(peekNamedArtworks()).toHaveLength(2);
  });

  it("keeps no painter for a ruler who does not care for pictures, nor with the pay at 0", () => {
    people[0].skills.artistry = 40;
    months(3);
    expect(seats()?.states).toEqual([]);
    expect(people[1].wealth).toBe(0);
    people[0].backstory = { tastes: [{ id: "art", polarity: "like", intensity: 60 }] } as never;
    months(1);
    expect(seats()?.states).toEqual([1]);
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, courtPainterPay: 0 });
    months(1);
    expect(seats()?.states).toEqual([]);
  });

  it("follows a work through a sale, the next buyer and the heir", () => {
    months(3);
    sellStateCollection(state, 1000);
    collectPurchase({ key: "character:2", stateId: 1 }, pictures, 0.5, 15, 1);
    expect(getWorksOf("market:1")).toHaveLength(1);
    collectPurchase({ key: "character:2", stateId: 1 }, pictures, 0.5, 15, 1);
    people[1].dead = true;
    settleCollectionHeirs();
    const owners = peekNamedArtworks()[0].owners.map(owner => owner.key);
    expect(owners).toEqual(["state:1", "market:1", "character:2", "state:1"]);
  });

  it("raises a dead painter's works from 1460 and not before", () => {
    months(3);
    people[1].dead = true;
    (people[1] as Character).deathYear = 1300;
    months(1);
    const [work] = peekNamedArtworks();
    expect(work.painterDiedYear).toBe(1300);
    expect(getWorkResaleFactor(work)).toBe(1);
    simulationContext.currentYear = 1460;
    expect(getWorkResaleFactor(work)).toBe(1.5);
    expect(getWorkResaleFactor({})).toBe(1);
    // 0.6 of 30, half as much again for the master's.
    expect(sellStateCollection(state, 1000)).toBe(27);
    expect(getWorksOf("state:1")).toHaveLength(0);
  });
});
