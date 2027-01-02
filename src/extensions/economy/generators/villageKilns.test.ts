import { describe, expect, it } from "vitest";
import { getTownPotterShare, splitKilnWare } from "./villageKilns";

const base = { capacityLots: 20, farmWanted: 10, townWanted: 6, treasury: 100, price: 2 };

describe("village kilns", () => {
  it("fires the farms' own ware first, then the towns' as far as the market can pay", () => {
    expect(splitKilnWare(base)).toEqual({ farm: 10, town: 6 });
    expect(splitKilnWare({ ...base, capacityLots: 12 })).toEqual({ farm: 10, town: 2 });
    expect(splitKilnWare({ ...base, capacityLots: 4 })).toEqual({ farm: 4, town: 0 });
    // The farms' ware moves no money, so an empty treasury stops only the towns'.
    expect(splitKilnWare({ ...base, treasury: 4 })).toEqual({ farm: 10, town: 2 });
  });

  it("leaves the town potters the whole month of ware where no kiln works", () => {
    expect(getTownPotterShare(undefined)).toBe(1);
    expect(getTownPotterShare({ villageKilns: { townShare: 0.75 } as never })).toBe(0.25);
  });
});
