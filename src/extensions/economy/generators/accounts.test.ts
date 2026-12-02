import { afterEach, describe, expect, it } from "vitest";
import type { Burg } from "../../hostTypes";
import { measureTickStep, rn } from "../../hostUtils";
import {
  dropTradeEscrow,
  postBurgCash,
  postCharacterCash,
  postDepartmentCash,
  postGuildCash,
  postMarketCash,
  postPersonalCash,
  postPersonalPoolCash,
  postRuralHouseholdCash,
  postStateCash,
  postStatePurseCash,
  postTradeCapital,
  postTradeEscrow,
  postUrbanHouseholdCash,
  setBurgCash,
  setCharacterCash,
  setDepartmentCash,
  setGuildCash,
  setMarketCash,
  setPersonalCash,
  setRuralHouseholdCash,
  setStateCash,
  setStatePurseCash,
  setTradeCapital,
  setUrbanHouseholdCash,
  startMoneyFlowTotals,
  transferMarketCash,
  writeBoundCharacterCash
} from "./accounts";
import type { GuildKnowledgeStock } from "./guildKnowledgeTypes";
import type { MarketTreasury } from "./marketTypes";
import type { PersonalCashAccount } from "./personalCashLedger";

const treasury = (balance: number): MarketTreasury => ({ balance, ruralGrainPayable: 0 });

describe("market cash", () => {
  let stop: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    stop = undefined;
  });

  it("matches the rounded subtraction and addition it replaces, bit for bit", () => {
    // Pseudo-random balances and amounts with long fractions, where rounding order would show.
    let seed = 12345;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 20000; i++) {
      const balance = (next() - 0.3) * 1e6 * next();
      const amount = next() * 1e5 * next();
      for (const digits of [2, 4]) {
        const paid = treasury(balance);
        postMarketCash(paid, -amount, "test", digits);
        expect(Object.is(paid.balance, rn(balance - amount, digits))).toBe(true);
        const received = treasury(balance);
        postMarketCash(received, amount, "test", digits);
        expect(Object.is(received.balance, rn(balance + amount, digits))).toBe(true);
      }
      const unrounded = treasury(balance);
      postMarketCash(unrounded, amount, "test", null);
      expect(Object.is(unrounded.balance, balance + amount)).toBe(true);
      expect(Object.is(rn(balance + amount, 2), Math.round((balance + amount) * 100) / 100)).toBe(true);
    }
  });

  it("sums each change by step, channel and account kind while a ledger is attached", () => {
    const flows = startMoneyFlowTotals();
    stop = flows.stop;
    const t = treasury(100);
    measureTickStep("production:heating", () => {
      postMarketCash(t, 12.5, "heating.merchantRevenue");
      postMarketCash(t, 0.25, "heating.merchantRevenue");
    });
    measureTickStep("production:marketMaintenance", () => setMarketCash(t, 0, "market.maintenance"));
    postMarketCash(t, -1, "outside");

    expect(t.balance).toBe(-1);
    const { byStep } = flows.totals;
    expect(byStep.get("production:heating")?.get("heating.merchantRevenue")?.get("market")).toBe(12.75);
    expect(byStep.get("production:marketMaintenance")?.get("market.maintenance")?.get("market")).toBe(-112.75);
    expect(byStep.get("-")?.get("outside")?.get("market")).toBe(-1);
  });

  it("pays between two markets as the two rounded writes it replaces, both sides under one channel", () => {
    const flows = startMoneyFlowTotals();
    stop = flows.stop;
    const buyer = treasury(1000.004);
    const seller = treasury(-3.333);
    transferMarketCash(buyer, seller, 12.345678, "grain.arbitrage");
    expect(buyer.balance).toBe(rn(1000.004 - 12.345678, 2));
    expect(seller.balance).toBe(rn(-3.333 + 12.345678, 2));
    const sum = flows.totals.byStep.get("-")?.get("grain.arbitrage")?.get("market") ?? NaN;
    expect(sum).toBeCloseTo(buyer.balance - 1000.004 + seller.balance + 3.333, 9);
  });

  it("records nothing once stopped", () => {
    const flows = startMoneyFlowTotals();
    flows.stop();
    const t = treasury(5);
    postMarketCash(t, 1, "after");
    expect(flows.totals.byStep.size).toBe(0);
    expect(t.balance).toBe(6);
  });
});

describe("town treasury", () => {
  it("counts a missing treasury as 0, rounds like the market, and posts as a burg", () => {
    const flows = startMoneyFlowTotals();
    try {
      const burg = { i: 1 } as Burg;
      postBurgCash(burg, 10.004, "town.works");
      expect(burg.treasury).toBe(10);
      postBurgCash(burg, -2.5, "town.works");
      expect(burg.treasury).toBe(rn(10 - 2.5, 2));
      postBurgCash(burg, 0.0001, "salt.owner", null);
      expect(burg.treasury).toBe(7.5 + 0.0001);
      setBurgCash(burg, 0, "burg.seed");
      const byKind = flows.totals.byStep.get("-");
      expect(byKind?.get("town.works")?.get("burg")).toBeCloseTo(7.5, 9);
      expect(byKind?.get("burg.seed")?.get("burg")).toBeCloseTo(-7.5001, 9);
    } finally {
      flows.stop();
    }
  });
});

describe("state treasury", () => {
  it("rounds at the digits given, counts a missing treasury as 0, and posts as a state", () => {
    const flows = startMoneyFlowTotals();
    try {
      const state: { treasury?: number } = {};
      postStateCash(state, 1.23456, "navy.import", 4);
      expect(state.treasury).toBe(rn(1.23456, 4));
      postStateCash(state, -0.5, "navy.wages", 4);
      expect(state.treasury).toBe(rn(rn(1.23456, 4) - 0.5, 4));
      expect(setStateCash(state, 0, "load.repair")).toBe(0);
      const byChannel = flows.totals.byStep.get("-");
      expect(byChannel?.get("navy.import")?.get("state")).toBe(rn(1.23456, 4));
      expect(byChannel?.get("load.repair")?.get("state")).toBeCloseTo(-(rn(1.23456, 4) - 0.5), 9);
    } finally {
      flows.stop();
    }
  });
});

describe("guild treasury", () => {
  it("rounds like a town and posts as a guild", () => {
    const flows = startMoneyFlowTotals();
    try {
      const guild: GuildKnowledgeStock = { burgId: 1, domain: "metallurgy", stock: 0, treasury: 0 };
      postGuildCash(guild, 3.336, "guild.profitShare");
      expect(guild.treasury).toBe(3.34);
      postGuildCash(guild, -1, "guild.masterStipend");
      expect(setGuildCash(guild, 0, "personalCash.guildPurse")).toBe(0);
      const byChannel = flows.totals.byStep.get("-");
      expect(byChannel?.get("guild.profitShare")?.get("guild")).toBe(3.34);
      expect(byChannel?.get("personalCash.guildPurse")?.get("guild")).toBeCloseTo(-2.34, 9);
    } finally {
      flows.stop();
    }
  });
});

describe("personal cash", () => {
  it("adds whole cents exactly and posts money as a character", () => {
    const flows = startMoneyFlowTotals();
    try {
      const account: PersonalCashAccount = {
        id: "person:a",
        stateId: 1,
        balance: 0,
        status: "active",
        managed: true,
        initialized: true
      };
      expect(postPersonalCash(account, 250, "personalCash.wage")).toBe(250);
      postPersonalCash(account, -75, "personalCash.living");
      expect(account.balance).toBe(175);
      setPersonalCash(account, 0, "personalCash.cancel");
      postPersonalPoolCash(-40, "personalCash.poolToAccount");
      const byChannel = flows.totals.byStep.get("-");
      expect(byChannel?.get("personalCash.wage")?.get("character")).toBe(2.5);
      expect(byChannel?.get("personalCash.cancel")?.get("character")).toBe(-1.75);
      expect(byChannel?.get("personalCash.poolToAccount")?.get("character")).toBe(-0.4);
    } finally {
      flows.stop();
    }
  });
});

describe("character cash", () => {
  it("posts a plain wealth field once under the caller's channel", () => {
    const flows = startMoneyFlowTotals();
    try {
      const person: { wealth?: number } = {};
      expect(postCharacterCash(person, 1.005, "stipend.rival")).toBe(rn(1.005, 2));
      setCharacterCash(person, 0, "debt.coupSeizure");
      const byChannel = flows.totals.byStep.get("-");
      expect(byChannel?.get("stipend.rival")?.get("character")).toBe(rn(1.005, 2));
      expect(byChannel?.get("debt.coupSeizure")?.get("character")).toBe(-rn(1.005, 2));
    } finally {
      flows.stop();
    }
  });

  it("posts a bound account once, under the caller's channel, and a bare write as character.wealth", () => {
    const flows = startMoneyFlowTotals();
    try {
      const account: PersonalCashAccount = {
        id: "person:b",
        stateId: 1,
        balance: 100,
        status: "active",
        managed: true,
        initialized: true
      };
      const person = {} as { wealth?: number };
      Object.defineProperty(person, "wealth", {
        get: () => account.balance / 100,
        set: (value: number) => writeBoundCharacterCash(account, Math.round(value * 100))
      });
      expect(postCharacterCash(person, 2.5, "stipend.manager")).toBe(3.5);
      expect(account.balance).toBe(350);
      person.wealth = 1;
      const byChannel = flows.totals.byStep.get("-");
      expect(byChannel?.get("stipend.manager")?.get("character")).toBe(2.5);
      expect(byChannel?.get("character.wealth")?.get("character")).toBe(-2.5);
    } finally {
      flows.stop();
    }
  });
});

describe("household purses", () => {
  it("rounds like a town and posts as urban and rural households", () => {
    const flows = startMoneyFlowTotals();
    try {
      const town: { householdWealth?: number } = {};
      const farms: { ruralHouseholdWealth?: number } = {};
      postUrbanHouseholdCash(town, 4.006, "craft.wages");
      expect(town.householdWealth).toBe(4.01);
      setUrbanHouseholdCash(town, 1, "food.urbanRetail");
      postRuralHouseholdCash(farms, 2.5, "food.farmgate");
      setRuralHouseholdCash(farms, 0, "lords.rent");
      const byChannel = flows.totals.byStep.get("-");
      expect(byChannel?.get("craft.wages")?.get("urbanHousehold")).toBe(4.01);
      expect(byChannel?.get("food.urbanRetail")?.get("urbanHousehold")).toBeCloseTo(-3.01, 9);
      expect(byChannel?.get("food.farmgate")?.get("ruralHousehold")).toBe(2.5);
      expect(byChannel?.get("lords.rent")?.get("ruralHousehold")).toBe(-2.5);
    } finally {
      flows.stop();
    }
  });
});

describe("state purses and merchants' capital", () => {
  it("posts a ruler's purse, a department, trading capital and escrow under their own kinds", () => {
    const flows = startMoneyFlowTotals();
    try {
      const state: { householdPurse?: number } = {};
      postStatePurseCash(state, 5, "treasury.departments");
      setStatePurseCash(state, 3, "stipend.ruler");
      const balances: Partial<Record<"marshalcy" | "ecclesiastica", number>> = {};
      postDepartmentCash(balances, "ecclesiastica", 1.234, "revenue.tithe");
      expect(balances.ecclesiastica).toBe(1.23);
      setDepartmentCash(balances, "marshalcy", 2, "treasury.departments");
      const treasury = { balance: 0, ruralGrainPayable: 0 } as MarketTreasury;
      postTradeCapital(treasury, 4, "tradeCapital.cashToWorking");
      setTradeCapital(treasury, 1, "tradeCapital.lock");
      postTradeEscrow(treasury, 0.004, "trade.escrow", null);
      dropTradeEscrow(treasury, "trade.escrowRelease");
      expect(treasury.tradeEscrow).toBeUndefined();
      const byChannel = flows.totals.byStep.get("-");
      expect(byChannel?.get("treasury.departments")?.get("statePurse")).toBe(5);
      expect(byChannel?.get("stipend.ruler")?.get("statePurse")).toBe(-2);
      expect(byChannel?.get("treasury.departments")?.get("department")).toBe(2);
      expect(byChannel?.get("tradeCapital.lock")?.get("tradeCapital")).toBe(-3);
      expect(byChannel?.get("trade.escrowRelease")?.get("tradeEscrow")).toBe(-0.004);
    } finally {
      flows.stop();
    }
  });
});
