import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Character } from "@/extensions/characters/characterTypes";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import type { NobleHolding } from "@/extensions/nobility/holdings/types";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import {
  collectPurchase,
  mergeStateCollections,
  peekArtCollections,
  settleCollectionHeirs,
  takeFromCollection
} from "./artCollections";
import { getResaleShare, sellStateCollection, settleCharacterCollectionSales } from "./collectionSales";
import { Goods } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import type { Market } from "./marketTypes";

const people: Character[] = [];
const holdings: NobleHolding[] = [];
vi.mock("@/extensions/characters/charactersContext", async original => ({
  ...(await original<object>()),
  hasCharactersContext: () => true,
  getSimulationCharacters: () => people
}));
vi.mock("@/extensions/nobility/nobilityContext", () => ({
  getHoldingsLedger: () => holdings,
  getRulerId: () => 1
}));

const JEWELRY = 1;
const ARTWORKS = 2;
const good = (i: number, name: string, value: number) =>
  ({ i, name, tags: [], value, unit: "piece", icon: name, color: "#000" }) as unknown as Good;
const jewels = { i: JEWELRY, name: "Jewelry" };
const pictures = { i: ARTWORKS, name: "Artworks" };
const person = (i: number, over: Partial<Character> = {}) =>
  ({ i, age: 40, state: 1, location: 1, wealth: 0, family: {}, ...over }) as unknown as Character;

describe("art collections (docs/plan/art-collections.md)", () => {
  let market: Market;
  let state: State;

  beforeEach(() => {
    state = { i: 1, form: "Monarchy", capital: 1, treasury: 0 } as unknown as State;
    worldContext.pack = {
      burgs: [undefined, { i: 1, market: 1, state: 1 }],
      states: [{ i: 0 }, state, { i: 2, treasury: 0 }],
      provinces: [undefined, { i: 1, state: 1 }]
    } as unknown as PackedGraph;
    const simulationContext = { extensions: {}, currentYear: 1300 };
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    setGoods([good(JEWELRY, "Jewelry", 50), good(ARTWORKS, "Artworks", 32)]);
    Goods.sync();
    market = {
      i: 1,
      centerBurgId: 1,
      goods: { [JEWELRY]: { stock: 0, price: 50 }, [ARTWORKS]: { stock: 0, price: 32 } },
      marketTreasury: { balance: 4000 }
    } as unknown as Market;
    setMarkets([market]);
    people.push(person(1));
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
  });

  afterEach(() => {
    people.length = 0;
    holdings.length = 0;
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    clearEconomyContext();
  });

  const owner = (key: string, stateId = 1) => ({ key, stateId });

  it("keeps the pieces bought and what they cost, and passes over other goods", () => {
    collectPurchase(owner("character:1"), pictures, 2, 60);
    collectPurchase(owner("character:1"), pictures, 1, 36);
    collectPurchase(owner("character:1"), { i: 9, name: "Spices" }, 5, 90);
    expect(peekArtCollections()["character:1"].pieces).toEqual({ [ARTWORKS]: { units: 3, paid: 96 } });
    expect(takeFromCollection("character:1", ARTWORKS, 1)).toBe(1);
    expect(peekArtCollections()["character:1"].pieces[ARTWORKS]).toEqual({ units: 2, paid: 64 });
    takeFromCollection("character:1", ARTWORKS, 5);
    expect(peekArtCollections()).toEqual({});
  });

  it("leaves the dead's pieces to the eldest living child, else to their state", () => {
    people[0].dead = true;
    people[0].family = { childIds: [2, 3, 4] } as Character["family"];
    people.push(
      person(2, { age: 30, dead: true }),
      person(3, { age: 12 }),
      person(4, { age: 20 }),
      person(5, { dead: true })
    );
    collectPurchase(owner("character:1"), pictures, 2, 60);
    collectPurchase(owner("character:5"), jewels, 1, 50);
    settleCollectionHeirs();
    expect(Object.keys(peekArtCollections()).sort()).toEqual(["character:4", "state:1"]);
  });

  it("hands a lost holding's, province's and merged state's pieces to the state that has them now", () => {
    holdings.push({ id: 7, retiredYear: 1299 } as NobleHolding);
    collectPurchase(owner("holding:7"), pictures, 1, 30);
    collectPurchase(owner("province:1"), pictures, 1, 30);
    settleCollectionHeirs();
    expect(Object.keys(peekArtCollections()).sort()).toEqual(["province:1", "state:1"]);
    mergeStateCollections(1, 2);
    expect(peekArtCollections()["state:2"].pieces[ARTWORKS].units).toBe(1);
    expect(peekArtCollections()["province:1"].stateId).toBe(2);
    // With no live state the pieces are scattered.
    (worldContext.pack.states[2] as State).removed = true;
    worldContext.pack.provinces[1].removed = true;
    settleCollectionHeirs();
    expect(peekArtCollections()).toEqual({});
  });

  it("sells a state's and its ruler's jewels before pictures, for what the market pays and no more", () => {
    collectPurchase(owner("state:1"), pictures, 10, 320);
    collectPurchase(owner("character:1"), jewels, 2, 100);
    const raised = sellStateCollection(state, 100);
    // Two jewels at 0.8 of 50 are 80; the other 20 is 3.125 pictures at 0.2 of 32.
    expect(raised).toBeCloseTo(100, 2);
    expect(market.goods[JEWELRY].stock).toBe(2);
    expect(market.goods[ARTWORKS].stock).toBeCloseTo(3.125, 4);
    expect(peekArtCollections()["state:1"].pieces[ARTWORKS].units).toBeCloseTo(6.875, 4);
    expect(state.treasury).toBe(raised);
    expect(market.marketTreasury!.balance).toBeCloseTo(4000 - raised, 2);
    // A market lays out at most a quarter of its cash.
    market.marketTreasury!.balance = 40;
    expect(sellStateCollection(state, 1000)).toBeLessThanOrEqual(10);
  });

  it("sells a person's pieces only when their purse is under some months of living", () => {
    collectPurchase(owner("character:1"), jewels, 5, 250);
    people[0].wealth = 1e6;
    settleCharacterCollectionSales();
    expect(market.goods[JEWELRY].stock).toBe(0);
    people[0].wealth = 0;
    settleCharacterCollectionSales();
    expect(people[0].wealth).toBeGreaterThan(0);
    expect(people[0].wealth).toBeCloseTo(4000 - market.marketTreasury!.balance, 2);
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, collectionSaleMonths: 0 });
    people[0].wealth = 0;
    settleCharacterCollectionSales();
    expect(people[0].wealth).toBe(0);
  });

  it("gives little for pictures in Europe before 1460, and a fair price after it and in Japan", () => {
    const options = worldContext.options;
    const share = (economyRegionProfile: EconomyRegionProfile, currentYear: number) => {
      worldContext.options = { economyRegionProfile } as typeof options;
      initEconomyContext({
        worldContext,
        simulationContext: { extensions: {}, currentYear }
      } as unknown as ExtensionAPI);
      return getResaleShare("Artworks");
    };
    expect(share("europe1300", 1300)).toBe(0.2);
    expect(share("europe1300", 1460)).toBe(0.6);
    expect(share("japanSengoku", 1300)).toBe(0.6);
    worldContext.options = options;
  });
});
