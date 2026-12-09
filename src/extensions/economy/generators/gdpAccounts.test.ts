import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import {
  getConstructionLabourIncome,
  getRuralImputedRent,
  getServiceIncome,
  getShipwrightLabourIncome
} from "./gdpAccounts";

describe("gdpAccounts", () => {
  afterEach(() => setMarketSettings(DEFAULT_MARKET_SETTINGS));

  it("counts pay for stockless work once, not goods sales, dues or workshop wages", () => {
    const income = getServiceIncome([
      { step: "taxes:publicSpending", ruralHouseholds: 10, urbanHouseholds: 5, characters: 2 },
      { step: "nobility:frontierGovernance", ruralHouseholds: -1, urbanHouseholds: 1 },
      // Farm families pay 100; 75 reaches the town households, the rest is market dues.
      { step: "production:ruralSpending", ruralHouseholds: -100, urbanHouseholds: 75 },
      { step: "production:householdSpending", urbanHouseholds: -20 },
      { step: "production:townWorks", urbanHouseholds: 3 },
      { step: "production:marketPayout", ruralHouseholds: 50 },
      { step: "production:burgLoop", urbanHouseholds: 40 }
    ]);
    expect(income).toBe(10 + 5 + 2 + 1 + 75 + 20 + 3);
  });

  it("counts the builders' wages the town treasury pays, apart from the service income", () => {
    const rows = [
      // The treasury pays 30 in wages; the households pay 12 of it out again for timber.
      { step: "production:construction", burgTreasury: -30, urbanHouseholds: 18, ruralHouseholds: 12 },
      { step: "production:townWorks", burgTreasury: -3, urbanHouseholds: 3 }
    ];
    expect(getConstructionLabourIncome(rows)).toBe(30);
    expect(getServiceIncome(rows)).toBe(3);
  });

  it("counts the shipwrights' wages of State and merchant hulls, not of surplus ships sold as goods", () => {
    const paid = (owner: "state" | "market" | "shipyard", amount: number) => ({
      yardBurgId: 1,
      marketId: 1,
      owner,
      payer: owner === "state" ? ("state" as const) : ("burg" as const),
      amount
    });
    expect(getShipwrightLabourIncome([paid("state", 5), paid("market", 3), paid("shipyard", 7)])).toBe(8);
  });

  it("imputes farm house rent as a share of the rural staple", () => {
    expect(getRuralImputedRent(1000)).toBeCloseTo(100);
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, ruralImputedRent: 0 });
    expect(getRuralImputedRent(1000)).toBe(0);
  });
});
