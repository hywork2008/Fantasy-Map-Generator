import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Emblem } from "@/types/emblem";
import { CULTURE_TYPES } from "@/types/models";
import { COA } from "./generator";
import { repairMissingEmblemCharges } from "./repairCharges";
import { getTypeCharges, typeMapping } from "./typeMapping";

const hasFile = (charge: string) => existsSync(`public/charges/${charge}.svg`);
const without = (): Emblem => ({ t1: "or", charges: [{ t: "gules", p: "e" } as never] });

describe("emblem charges", () => {
  it("has charges with artwork for every culture type but Generic", () => {
    for (const type of CULTURE_TYPES) if (type !== "Generic") expect(getTypeCharges(type), type).toBeDefined();
    const names = Object.values(typeMapping).flatMap(group => Object.keys(group));
    expect(names.filter(name => !hasFile(name))).toEqual([]);
  });

  it("names a charge for every culture type and for a type without charges", () => {
    for (const type of [...CULTURE_TYPES, "NoSuchType"]) {
      for (let i = 0; i < 200; i++) {
        const { charges = [] } = COA.generate(null, null, null, type);
        const unnamed = charges.filter(({ charge }) => charge !== "inescutcheon" && !hasFile(String(charge)));
        expect(unnamed, type).toEqual([]);
      }
    }
  });

  it("fills the charges missing from a saved map, alike within a state, and keeps the others", () => {
    const makePack = () => ({
      cultures: [{ type: "Generic" }, { type: "Desert" }],
      states: [{ i: 0 }, { i: 1, culture: 1, coa: without() }],
      provinces: [0 as never, { i: 1, state: 1, coa: without() }],
      burgs: [
        0 as never,
        { i: 1, state: 1, culture: 1, coa: without() },
        { i: 2, state: 0, culture: 0, coa: without() },
        { i: 3, state: 1, culture: 1, coa: { t1: "or", charges: [{ charge: "lute", t: "gules", p: "e" }] } },
        { i: 4, state: 1, culture: 1, coa: { custom: true } as Emblem }
      ]
    });
    const pack = makePack();
    expect(repairMissingEmblemCharges(pack)).toBe(4);

    const stateCharge = pack.states[1].coa?.charges?.[0].charge;
    expect(Object.keys(typeMapping.Desert)).toContain(stateCharge);
    expect(pack.provinces[1].coa.charges?.[0].charge).toBe(stateCharge);
    expect(pack.burgs[1].coa.charges?.[0].charge).toBe(stateCharge);
    expect(hasFile(String(pack.burgs[2].coa.charges?.[0].charge))).toBe(true);
    expect(pack.burgs[3].coa.charges?.[0].charge).toBe("lute");
    expect(pack.burgs[4].coa).toEqual({ custom: true });

    expect(repairMissingEmblemCharges(pack)).toBe(0);
    const again = makePack();
    repairMissingEmblemCharges(again);
    expect(again).toEqual(pack);
  });
});
